// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPoseidon} from "./PrivateGrantPool.sol";

interface IV2Verifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[13] calldata)
        external view returns (bool);
}

interface IV2Token {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

/// @notice Recoverable fixed-size pool for the Veilgrant test network.
contract RecoverableGrantPool {
    uint256 private constant FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 private constant GRANT_CAPACITY = 8;
    uint256 private constant NOTE_CAPACITY = 16;
    bytes32 private constant ORDER_DOMAIN = keccak256("Veilgrant private grant testnet v2");

    struct Order {
        uint256 activeRoot;
        uint256 noteRoot;
        uint256 nullifier;
        uint256 nextNote;
        address recipient;
        uint64 amount;
        uint48 time;
        bytes32 keyCommitment;
        uint256 sealedHigh;
        uint256 sealedLow;
        uint256 ownerTag;
    }

    struct Proof {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
    }

    error InvalidDeposit();
    error CapacityReached();
    error InvalidRevocation();
    error AlreadySpent();
    error KeyAlreadyUsed();
    error StaleGrantRoot();
    error UnknownNoteRoot();
    error WrongTime();
    error InvalidOrder();
    error InvalidSignature();
    error InvalidProof();
    error TokenTransferFailed();
    error Reentrancy();

    event GrantRegistered(uint256 grantIndex, uint256 grantCommitment, uint256 noteIndex, uint256 noteCommitment);
    event GrantRevoked(uint256 grantIndex, uint256 newActiveRoot);
    event Settled(
        uint256 indexed nullifier, address recipient, uint64 amount, uint256 changeCommitment,
        uint256 changeIndex, uint256 sealedHigh, uint256 sealedLow, bool recovery
    );

    IPoseidon public immutable hasher;
    IV2Verifier public immutable verifier;
    IV2Token public immutable token;
    uint256[32] private grants;
    uint256[32] private notes;
    uint256 public grantCount;
    uint256 public noteCount;
    mapping(uint256 => bytes32) private revocations;
    mapping(uint256 => bool) private registeredGrant;
    mapping(uint256 => bool) public knownNoteRoot;
    mapping(uint256 => bool) public spent;
    mapping(bytes32 => bool) public usedKey;
    bool private entered;

    modifier nonReentrant() {
        if (entered) revert Reentrancy();
        entered = true;
        _;
        entered = false;
    }

    constructor(IPoseidon hasher_, IV2Verifier verifier_, IV2Token token_) {
        hasher = hasher_;
        verifier = verifier_;
        token = token_;
        _initialize(grants, GRANT_CAPACITY, 1);
        _initialize(notes, NOTE_CAPACITY, 2);
        knownNoteRoot[notes[1]] = true;
    }

    function activeRoot() external view returns (uint256) { return grants[1]; }
    function noteRoot() external view returns (uint256) { return notes[1]; }

    function deposit(uint256 grantCommitment, uint256 blindedKey, bytes32 revocationHash, uint64 amount)
        external nonReentrant
    {
        if (grantCommitment == 0 || grantCommitment >= FIELD || registeredGrant[grantCommitment]
            || blindedKey == 0 || blindedKey >= FIELD
            || revocationHash == bytes32(0) || amount == 0) revert InvalidDeposit();
        uint256 grantIndex = grantCount;
        if (grantIndex >= GRANT_CAPACITY || noteCount >= NOTE_CAPACITY) revert CapacityReached();
        uint256 commitment = _hash(8, _hash(7, grantCommitment, blindedKey), amount);
        if (commitment == 0) revert InvalidDeposit();
        grantCount = grantIndex + 1;
        registeredGrant[grantCommitment] = true;
        revocations[grantIndex] = revocationHash;
        _update(grants, GRANT_CAPACITY + grantIndex, _hash(11, grantCommitment, 1), 1);
        uint256 noteIndex = _appendNote(commitment);
        uint256 beforeBalance = token.balanceOf(address(this));
        if (!token.transferFrom(msg.sender, address(this), amount)
            || token.balanceOf(address(this)) != beforeBalance + amount) revert TokenTransferFailed();
        emit GrantRegistered(grantIndex, grantCommitment, noteIndex, commitment);
    }

    function revoke(uint256 grantIndex, uint256 grantCommitment, bytes32 secret) external {
        if (grantIndex >= grantCount || grantCommitment == 0 || grantCommitment >= FIELD
            || revocations[grantIndex] != keccak256(abi.encode(secret))
            || grants[GRANT_CAPACITY + grantIndex] != _hash(11, grantCommitment, 1)) revert InvalidRevocation();
        delete revocations[grantIndex];
        _update(grants, GRANT_CAPACITY + grantIndex, _hash(11, grantCommitment, 0), 1);
        emit GrantRevoked(grantIndex, grants[1]);
    }

    // A sender can refresh the proof's roots and time without signing a different payment.
    function orderDigest(Order calldata order) public view returns (bytes32) {
        return keccak256(abi.encode(
            ORDER_DOMAIN, block.chainid, address(this), order.nullifier, order.recipient,
            order.amount, order.nextNote, order.keyCommitment, order.sealedHigh, order.sealedLow
        ));
    }

    function spend(Order calldata order, Proof calldata proof, bytes calldata signature) external nonReentrant {
        _checkCommon(order);
        if (order.time < block.timestamp || order.time > block.timestamp + 900) revert WrongTime();
        if (order.ownerTag != 0 || order.keyCommitment == bytes32(0)) revert InvalidOrder();
        if (usedKey[order.keyCommitment]) revert KeyAlreadyUsed();
        if (!_validLamport(orderDigest(order), order.keyCommitment, signature)) revert InvalidSignature();
        _verify(order, proof, 0);
        usedKey[order.keyCommitment] = true;
        _settle(order, false);
    }

    function recover(Order calldata order, Proof calldata proof) external nonReentrant {
        _checkCommon(order);
        if (order.time > block.timestamp) revert WrongTime();
        if (order.ownerTag == 0 || order.keyCommitment != bytes32(0)
            || order.nextNote != 0 || order.sealedHigh != 0 || order.sealedLow != 0) revert InvalidOrder();
        _verify(order, proof, 1);
        _settle(order, true);
    }

    function _checkCommon(Order calldata order) private view {
        if (spent[order.nullifier]) revert AlreadySpent();
        if (order.activeRoot != grants[1]) revert StaleGrantRoot();
        if (!knownNoteRoot[order.noteRoot]) revert UnknownNoteRoot();
        if (order.amount == 0 || order.recipient == address(0) || order.recipient == address(this)
            || order.nullifier == 0) revert InvalidOrder();
    }

    function _verify(Order calldata order, Proof calldata proof, uint256 mode) private view {
        uint256 key = uint256(order.keyCommitment);
        uint256[13] memory inputs = [
            mode, order.activeRoot, order.noteRoot, order.nullifier, order.nextNote, uint256(uint160(order.recipient)),
            uint256(order.amount), uint256(order.time), key >> 128, uint256(uint128(key)), order.sealedHigh,
            order.sealedLow, order.ownerTag
        ];
        if (!verifier.verifyProof(proof.a, proof.b, proof.c, inputs)) revert InvalidProof();
    }

    function _settle(Order calldata order, bool recovery) private {
        spent[order.nullifier] = true;
        uint256 changeIndex = order.nextNote == 0 ? type(uint256).max : _appendNote(order.nextNote);
        uint256 beforeBalance = token.balanceOf(order.recipient);
        if (!token.transfer(order.recipient, order.amount)
            || token.balanceOf(order.recipient) != beforeBalance + order.amount) revert TokenTransferFailed();
        emit Settled(
            order.nullifier, order.recipient, order.amount, order.nextNote, changeIndex,
            order.sealedHigh, order.sealedLow, recovery
        );
    }

    function _validLamport(bytes32 digest, bytes32 commitment, bytes calldata signature) private pure returns (bool) {
        // Each pair supplies the selected secret and the other public hash.
        if (signature.length != 256 * 64) return false;
        bytes memory reconstructed = new bytes(256 * 64);
        assembly ("memory-safe") {
            let target := add(reconstructed, 32)
            for { let bit := 0 } lt(bit, 256) { bit := add(bit, 1) } {
                let index := mul(bit, 64)
                mstore(0, calldataload(add(signature.offset, index)))
                let selected := keccak256(0, 32)
                let other := calldataload(add(add(signature.offset, index), 32))
                let pair := add(target, index)
                switch and(shr(bit, digest), 1)
                case 0 { mstore(pair, selected) mstore(add(pair, 32), other) }
                default { mstore(pair, other) mstore(add(pair, 32), selected) }
            }
        }
        return keccak256(reconstructed) == commitment;
    }

    function _hash(uint256 domain, uint256 left, uint256 right) private view returns (uint256) {
        return hasher.poseidon([domain, left, right]);
    }

    function _initialize(uint256[32] storage tree, uint256 width, uint256 domain) private {
        uint256 zero;
        while (width > 1) {
            zero = _hash(domain, zero, zero);
            for (uint256 node = width >> 1; node < width; ++node) tree[node] = zero;
            width >>= 1;
        }
    }

    function _update(uint256[32] storage tree, uint256 index, uint256 leaf, uint256 domain) private {
        tree[index] = leaf;
        while (index > 1) {
            index >>= 1;
            tree[index] = _hash(domain, tree[index << 1], tree[(index << 1) + 1]);
        }
    }

    function _appendNote(uint256 commitment) private returns (uint256 index) {
        index = noteCount;
        if (index >= NOTE_CAPACITY) revert CapacityReached();
        noteCount = index + 1;
        _update(notes, NOTE_CAPACITY + index, commitment, 2);
        knownNoteRoot[notes[1]] = true;
    }
}

