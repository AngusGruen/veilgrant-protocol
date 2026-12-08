pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";

template HashPair(domain) {
    signal input left;
    signal input right;
    signal output out;
    component hash = Poseidon(3);
    hash.inputs[0] <== domain;
    hash.inputs[1] <== left;
    hash.inputs[2] <== right;
    out <== hash.out;
}

template MerkleRoot(depth, domain) {
    signal input leaf;
    signal input siblings[depth];
    signal input directions[depth];
    signal output root;
    signal nodes[depth + 1];
    signal offset[depth];
    component hashes[depth];
    nodes[0] <== leaf;
    for (var level = 0; level < depth; level++) {
        directions[level] * (directions[level] - 1) === 0;
        offset[level] <== directions[level] * (siblings[level] - nodes[level]);
        hashes[level] = HashPair(domain);
        hashes[level].left <== nodes[level] + offset[level];
        hashes[level].right <== siblings[level] - offset[level];
        nodes[level + 1] <== hashes[level].out;
    }
    root <== nodes[depth];
}

template Note() {
    signal input grant;
    signal input secret;
    signal input keyHigh;
    signal input keyLow;
    signal input balance;
    signal output commitment;
    signal output key;
    component keyHighRange = Num2Bits(128);
    keyHighRange.in <== keyHigh;
    component keyLowRange = Num2Bits(128);
    keyLowRange.in <== keyLow;
    key <== HashPair(5)(keyHigh, keyLow);
    signal blindedKey <== HashPair(6)(secret, key);
    signal scopedKey <== HashPair(7)(grant, blindedKey);
    commitment <== HashPair(8)(scopedKey, balance);
}

template Exit() {
    signal input mode;
    signal input activeRoot;
    signal input noteRoot;
    signal input nullifier;
    signal input nextNote;
    signal input recipient;
    signal input amount;
    signal input time;
    signal input keyHigh;
    signal input keyLow;
    signal input sealedHigh;
    signal input sealedLow;
    signal input ownerTag;

    signal input grantSecret;
    signal input policyRecipient;
    signal input expires;
    signal input recoveryKey;
    signal input recoverySecret;
    signal input active;
    signal input balance;
    signal input noteSecret;
    signal input inputKeyHigh;
    signal input inputKeyLow;
    signal input nextKeyHigh;
    signal input nextKeyLow;
    signal input grantSiblings[3];
    signal input grantDirections[3];
    signal input noteSiblings[4];
    signal input noteDirections[4];

    mode * (mode - 1) === 0;
    active * (active - 1) === 0;
    signal remaining <== balance - amount;
    component amountRange = Num2Bits(64);
    amountRange.in <== amount;
    component balanceRange = Num2Bits(64);
    balanceRange.in <== balance;
    component remainingRange = Num2Bits(64);
    remainingRange.in <== remaining;
    component timeRange = Num2Bits(48);
    timeRange.in <== time;
    component expiryRange = Num2Bits(48);
    expiryRange.in <== expires;
    component destinationRange = Num2Bits(160);
    destinationRange.in <== recipient;
    component policyRange = Num2Bits(160);
    policyRange.in <== policyRecipient;
    component until = LessThan(48);
    until.in[0] <== time;
    until.in[1] <== expires;
    signal activeAndUnexpired <== active * until.out;

    // Mode 0 is a scoped Agent payment. Mode 1 is the owner's full recovery.
    activeAndUnexpired === 1 - mode;
    (recipient - policyRecipient) * (1 - mode) === 0;
    mode * remaining === 0;

    signal terms <== HashPair(3)(policyRecipient, expires);
    signal boundTerms <== HashPair(10)(terms, recoveryKey);
    signal grant <== HashPair(4)(grantSecret, boundTerms);
    signal zeroGrant <== IsZero()(grant);
    zeroGrant === 0;
    signal statusLeaf <== HashPair(11)(grant, active);
    signal grantRoot <== MerkleRoot(3, 1)(statusLeaf, grantSiblings, grantDirections);
    activeRoot === grantRoot;

    component oldNote = Note();
    oldNote.grant <== grant;
    oldNote.secret <== noteSecret;
    oldNote.keyHigh <== inputKeyHigh;
    oldNote.keyLow <== inputKeyLow;
    oldNote.balance <== balance;
    signal zeroOldNote <== IsZero()(oldNote.commitment);
    zeroOldNote === 0;
    signal inputRoot <== MerkleRoot(4, 2)(oldNote.commitment, noteSiblings, noteDirections);
    noteRoot === inputRoot;
    signal expectedNullifier <== HashPair(9)(noteSecret, oldNote.commitment);
    nullifier === expectedNullifier;

    keyHigh === (1 - mode) * inputKeyHigh;
    keyLow === (1 - mode) * inputKeyLow;
    signal actualRecoveryKey <== HashPair(12)(recoverySecret, 0);
    mode * (actualRecoveryKey - recoveryKey) === 0;
    signal exitIntent <== HashPair(14)(nullifier, recipient);
    signal privateOwnerTag <== HashPair(13)(recoverySecret, exitIntent);
    ownerTag === mode * privateOwnerTag;

    component change = Note();
    signal nextSecret <== HashPair(15)(noteSecret, oldNote.commitment);
    change.grant <== grant;
    change.secret <== nextSecret;
    change.keyHigh <== nextKeyHigh;
    change.keyLow <== nextKeyLow;
    change.balance <== remaining;
    signal empty <== IsZero()(remaining);
    signal sameKey <== IsZero()(oldNote.key - change.key);
    signal zeroChange <== IsZero()(change.commitment);
    (1 - empty) * sameKey === 0;
    (1 - empty) * zeroChange === 0;
    nextNote === (1 - empty) * change.commitment;

    // An owner who knows the previous note can recover this opening using public logs.
    signal highMask <== HashPair(16)(noteSecret, nullifier);
    signal lowMask <== HashPair(17)(noteSecret, nullifier);
    sealedHigh === (1 - empty) * (nextKeyHigh + highMask);
    sealedLow === (1 - empty) * (nextKeyLow + lowMask);
}

component main {public [mode, activeRoot, noteRoot, nullifier, nextNote, recipient, amount, time, keyHigh, keyLow, sealedHigh, sealedLow, ownerTag]} = Exit();
