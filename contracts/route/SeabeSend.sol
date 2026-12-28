// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.30;

import {IERC20, ITokenMessenger} from "./SeabeRoute.sol";

interface IDollar is IERC20 {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

/// Sends someone's own dollars to any wallet on Stellar, because they asked
/// for it. They sign it themselves and need no gas: anyone can hand it in. The
/// wallet is part of what they signed, so nobody can send the money elsewhere.
contract SeabeSend {
    event Sent(address indexed owner, uint256 amount, string wallet);

    /// Stellar, in Circle's numbering of chains.
    uint32 private constant STELLAR = 27;
    /// Asks Circle to vouch for it within seconds, for a fee of about 0.01%.
    uint32 private constant FAST = 1000;

    IDollar public immutable dollar;
    ITokenMessenger public immutable messenger;
    /// Circle's contract on Stellar that passes the dollars on to the wallet.
    bytes32 public immutable forwarder;

    constructor(IDollar dollar_, ITokenMessenger messenger_, bytes32 forwarder_) {
        dollar = dollar_;
        messenger = messenger_;
        forwarder = forwarder_;
        dollar_.approve(address(messenger_), type(uint256).max);
    }

    /// `salt` tells two equal payments apart. The dollar itself takes each signature only once.
    function send(
        address owner,
        uint256 amount,
        uint256 until,
        string calldata wallet,
        bytes32 salt,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        bytes32 nonce = keccak256(abi.encode(wallet, salt));
        dollar.receiveWithAuthorization(owner, address(this), amount, 0, until, nonce, v, r, s);
        burn(amount, wallet);
        emit Sent(owner, amount, wallet);
    }

    function burn(uint256 amount, string calldata wallet) private {
        messenger.depositForBurnWithHook(
            amount, STELLAR, forwarder, address(dollar), forwarder, amount / 1000 + 1, FAST, hook(wallet)
        );
    }

    /// Tells Circle's contract on Stellar whose wallet the dollars are for.
    function hook(string calldata wallet) private pure returns (bytes memory) {
        return abi.encodePacked(bytes24(0), uint32(0), uint32(bytes(wallet).length), wallet);
    }
}
