// SPDX-License-Identifier: GPL-3.0
/*
    Copyright 2021 0KIMS association.

    This file is generated with [snarkJS](https://github.com/iden3/snarkjs).

    snarkJS is a free software: you can redistribute it and/or modify it
    under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    snarkJS is distributed in the hope that it will be useful, but WITHOUT
    ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
    or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public
    License for more details.

    You should have received a copy of the GNU General Public License
    along with snarkJS. If not, see <https://www.gnu.org/licenses/>.
*/

pragma solidity >=0.7.0 <0.9.0;

contract Groth16Verifier {
    // Scalar field size
    uint256 constant r    = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    // Base field size
    uint256 constant q   = 21888242871839275222246405745257275088696311157297823662689037894645226208583;

    // Verification Key data
    uint256 constant alphax  = 8005748616132609375322807140455843955128276250096000528762209926858314918198;
    uint256 constant alphay  = 12987794078329257795633617346737123731398666926427235812743807966685444150726;
    uint256 constant betax1  = 2981008119264870756746530194529583672544968490096624950050567305624163764198;
    uint256 constant betax2  = 2433912703057384635958309795812799297110071976601459894271771241257231401472;
    uint256 constant betay1  = 7492282728987012053989248079152257709566911129997288302998906480441522421872;
    uint256 constant betay2  = 19786845113059892707193436257301965749867586648709413374278881361026601829871;
    uint256 constant gammax1 = 11559732032986387107991004021392285783925812861821192530917403151452391805634;
    uint256 constant gammax2 = 10857046999023057135944570762232829481370756359578518086990519993285655852781;
    uint256 constant gammay1 = 4082367875863433681332203403145435568316851327593401208105741076214120093531;
    uint256 constant gammay2 = 8495653923123431417604973247489272438418190587263600148770280649306958101930;
    uint256 constant deltax1 = 15623929138936447696040153026766811670738942972669778591600785884405386892312;
    uint256 constant deltax2 = 20513423173960560769074158390034129968668075036409561758999140515280639246914;
    uint256 constant deltay1 = 6277204176791200563328402973347806230656526057591618962704531772380541004684;
    uint256 constant deltay2 = 5721473714007938199560440210274483867145812525224671461785918400950756914274;

    
    uint256 constant IC0x = 17117768899720973054784956602495926354036970296723542148552018784403008542403;
    uint256 constant IC0y = 18452932923638253210259553184115802545197109754909078296974422089061729149122;
    
    uint256 constant IC1x = 13481679516318538163065110041842759874546897817202400893905134885347582438306;
    uint256 constant IC1y = 15702757271221058733383350494995774061686194211654756504819347658766105889507;
    
    uint256 constant IC2x = 6503867001894514437746291244697863439138173465737785617078232305553752453471;
    uint256 constant IC2y = 11821785488554821229567588180880413154683813574838241203073286742966010456648;
    
    uint256 constant IC3x = 10161063978955511691167676404629800478616850926936761967512937781480274163258;
    uint256 constant IC3y = 3741644161699177416890478709374437658771919988794989273152944712168900735105;
    
    uint256 constant IC4x = 17663246284820001711964180433386070743263496715306071392286932541527820567145;
    uint256 constant IC4y = 21137178750767008561627543065469279843769186344943472698974282455413500855692;
    
    uint256 constant IC5x = 16055604600469370260678987938265198688224479128495482931881561467019880317258;
    uint256 constant IC5y = 9555265689486235844570193324077259925143116170300110899113953700326400476477;
    
    uint256 constant IC6x = 17789767205325524493155280186352621448101138903043278475693612211787101548694;
    uint256 constant IC6y = 10035861305463597846913817021178073203658724972115630432045943235822067402038;
    
    uint256 constant IC7x = 18219691553489016177226832441776649128437907600803616945059300032980620306653;
    uint256 constant IC7y = 6618854488450101836415201707718200027485563985142510218638819124889618114753;
    
    uint256 constant IC8x = 3979531856149900114134966975190773978998808453605627866809239433208615801397;
    uint256 constant IC8y = 18707678567286997379047747761998390394500853999930174230873979163879731213006;
    
    uint256 constant IC9x = 312087187199346648385762004354171774749685865797221756422948131178429799908;
    uint256 constant IC9y = 18059002213675093427442859169849554474222419222744306523543232191469334285605;
    
    uint256 constant IC10x = 8156348509030220022690768919619596586453418714317104051410774386387676337433;
    uint256 constant IC10y = 10526333302344198167656288941213730299610597203037887703384421906137770096981;
    
    uint256 constant IC11x = 4547662403650368862860455039113181136215509367461989451574102107135334215655;
    uint256 constant IC11y = 6618524958164277957100875453245206845874830091654033168045958892060465410065;
    
    uint256 constant IC12x = 2416861383751615297184106233068058516254255140345763452728763723439103541398;
    uint256 constant IC12y = 7473107238773519414376879966644105962168411384137593365882720465506784670727;
    
    uint256 constant IC13x = 19420290096451211503528848647178593216509536565744802720954153504412609473101;
    uint256 constant IC13y = 19792416485763219879646383228333971642907276552661361367632802147666176004790;
    
 
    // Memory data
    uint16 constant pVk = 0;
    uint16 constant pPairing = 128;

    uint16 constant pLastMem = 896;

    function verifyProof(uint[2] calldata _pA, uint[2][2] calldata _pB, uint[2] calldata _pC, uint[13] calldata _pubSignals) public view returns (bool) {
        assembly {
            function checkField(v) {
                if iszero(lt(v, r)) {
                    mstore(0, 0)
                    return(0, 0x20)
                }
            }
            
            // G1 function to multiply a G1 value(x,y) to value in an address
            function g1_mulAccC(pR, x, y, s) {
                let success
                let mIn := mload(0x40)
                mstore(mIn, x)
                mstore(add(mIn, 32), y)
                mstore(add(mIn, 64), s)

                success := staticcall(sub(gas(), 2000), 7, mIn, 96, mIn, 64)

                if iszero(success) {
                    mstore(0, 0)
                    return(0, 0x20)
                }

                mstore(add(mIn, 64), mload(pR))
                mstore(add(mIn, 96), mload(add(pR, 32)))

                success := staticcall(sub(gas(), 2000), 6, mIn, 128, pR, 64)

                if iszero(success) {
                    mstore(0, 0)
                    return(0, 0x20)
                }
            }

            function checkPairing(pA, pB, pC, pubSignals, pMem) -> isOk {
                let _pPairing := add(pMem, pPairing)
                let _pVk := add(pMem, pVk)

                mstore(_pVk, IC0x)
                mstore(add(_pVk, 32), IC0y)

                // Compute the linear combination vk_x
                
                g1_mulAccC(_pVk, IC1x, IC1y, calldataload(add(pubSignals, 0)))
                
                g1_mulAccC(_pVk, IC2x, IC2y, calldataload(add(pubSignals, 32)))
                
                g1_mulAccC(_pVk, IC3x, IC3y, calldataload(add(pubSignals, 64)))
                
                g1_mulAccC(_pVk, IC4x, IC4y, calldataload(add(pubSignals, 96)))
                
                g1_mulAccC(_pVk, IC5x, IC5y, calldataload(add(pubSignals, 128)))
                
                g1_mulAccC(_pVk, IC6x, IC6y, calldataload(add(pubSignals, 160)))
                
                g1_mulAccC(_pVk, IC7x, IC7y, calldataload(add(pubSignals, 192)))
                
                g1_mulAccC(_pVk, IC8x, IC8y, calldataload(add(pubSignals, 224)))
                
                g1_mulAccC(_pVk, IC9x, IC9y, calldataload(add(pubSignals, 256)))
                
                g1_mulAccC(_pVk, IC10x, IC10y, calldataload(add(pubSignals, 288)))
                
                g1_mulAccC(_pVk, IC11x, IC11y, calldataload(add(pubSignals, 320)))
                
                g1_mulAccC(_pVk, IC12x, IC12y, calldataload(add(pubSignals, 352)))
                
                g1_mulAccC(_pVk, IC13x, IC13y, calldataload(add(pubSignals, 384)))
                

                // -A
                mstore(_pPairing, calldataload(pA))
                mstore(add(_pPairing, 32), mod(sub(q, calldataload(add(pA, 32))), q))

                // B
                mstore(add(_pPairing, 64), calldataload(pB))
                mstore(add(_pPairing, 96), calldataload(add(pB, 32)))
                mstore(add(_pPairing, 128), calldataload(add(pB, 64)))
                mstore(add(_pPairing, 160), calldataload(add(pB, 96)))

                // alpha1
                mstore(add(_pPairing, 192), alphax)
                mstore(add(_pPairing, 224), alphay)

                // beta2
                mstore(add(_pPairing, 256), betax1)
                mstore(add(_pPairing, 288), betax2)
                mstore(add(_pPairing, 320), betay1)
                mstore(add(_pPairing, 352), betay2)

                // vk_x
                mstore(add(_pPairing, 384), mload(add(pMem, pVk)))
                mstore(add(_pPairing, 416), mload(add(pMem, add(pVk, 32))))


                // gamma2
                mstore(add(_pPairing, 448), gammax1)
                mstore(add(_pPairing, 480), gammax2)
                mstore(add(_pPairing, 512), gammay1)
                mstore(add(_pPairing, 544), gammay2)

                // C
                mstore(add(_pPairing, 576), calldataload(pC))
                mstore(add(_pPairing, 608), calldataload(add(pC, 32)))

                // delta2
                mstore(add(_pPairing, 640), deltax1)
                mstore(add(_pPairing, 672), deltax2)
                mstore(add(_pPairing, 704), deltay1)
                mstore(add(_pPairing, 736), deltay2)


                let success := staticcall(sub(gas(), 2000), 8, _pPairing, 768, _pPairing, 0x20)

                isOk := and(success, mload(_pPairing))
            }

            let pMem := mload(0x40)
            mstore(0x40, add(pMem, pLastMem))

            // Validate that all evaluations ∈ F
            
            checkField(calldataload(add(_pubSignals, 0)))
            
            checkField(calldataload(add(_pubSignals, 32)))
            
            checkField(calldataload(add(_pubSignals, 64)))
            
            checkField(calldataload(add(_pubSignals, 96)))
            
            checkField(calldataload(add(_pubSignals, 128)))
            
            checkField(calldataload(add(_pubSignals, 160)))
            
            checkField(calldataload(add(_pubSignals, 192)))
            
            checkField(calldataload(add(_pubSignals, 224)))
            
            checkField(calldataload(add(_pubSignals, 256)))
            
            checkField(calldataload(add(_pubSignals, 288)))
            
            checkField(calldataload(add(_pubSignals, 320)))
            
            checkField(calldataload(add(_pubSignals, 352)))
            
            checkField(calldataload(add(_pubSignals, 384)))
            

            // Validate all evaluations
            let isValid := checkPairing(_pA, _pB, _pC, _pubSignals, pMem)

            mstore(0, isValid)
             return(0, 0x20)
         }
     }
 }
