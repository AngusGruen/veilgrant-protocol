# Veilgrant MCP connection

The local server connects MCP clients to the Sepolia Payments app. It uses a dedicated sending wallet for gas and an encrypted agent backup for payment access. The contract enforces the recipient, budget and expiry. The App owner can revoke access and recover unused vtUSD.

## Set up payment access

1. Clone `AngusGruen/veilgrant-protocol` and run `npm ci` with Node.js 22 or later.
2. Set `VEILGRANT_RELAY_PASSWORD` to a local passphrase of at least 12 characters. Run `npm run mcp:relay -- /absolute/private/path/relay.json`. Keep the encrypted keystore in that private directory. The command prints the sending wallet address. Give it Sepolia ETH for gas.
3. In [Create access](https://veilgrant.com/app/#create-access), connect your separate funding wallet. Enter the sending wallet address, the approved recipient, budget and duration. Choose **Local MCP**, download both encrypted backups and add test vtUSD to the budget.
4. In your MCP client, add the local server below. Use the absolute path to the cloned repository. Pass the required settings to the launched process using your client’s local environment or secret configuration.

```json
{
  "mcpServers": {
    "veilgrant": {
      "command": "node",
      "args": ["/absolute/path/veilgrant-protocol/mcp/server.mjs"]
    }
  }
}
```

| Local setting | Value |
| --- | --- |
| `VEILGRANT_AGENT_BACKUP` | Absolute path to the encrypted **agent** backup. |
| `VEILGRANT_BACKUP_PASSPHRASE` | Passphrase for that backup. |
| `VEILGRANT_MCP_SEND` | Set to `1` to enable transactions. The default supports reading and previewing. |
| `VEILGRANT_RELAY_KEYSTORE` | Absolute path to the encrypted sending wallet, required when sending is enabled. |
| `VEILGRANT_RELAY_PASSWORD` | Keystore passphrase, required when sending is enabled. |
| `VEILGRANT_SEPOLIA_RPC` | Optional Sepolia RPC URL. |
| `VEILGRANT_AGENT_STATE_DIR` | Optional persistent local directory for the signing journal. Defaults to `~/.veilgrant/agent`. |

Keep the owner backup separate from the Agent. Run a single signer for each dedicated sending wallet and keep the signing journal with it. The App produces a separate backup for Local MCP and opens browser payments with a browser backup. Restart the MCP server normally before starting another instance. If a crash leaves a `relay.lock` file, confirm that no signer holds that directory before removing the lock. Preserve `journal.json` so interrupted requests can resume without reusing a one-time key for a different order.

## Tools

| Tool | Action |
| --- | --- |
| `veilgrant_access` | Read the approved recipient, remaining budget, expiry and access status. |
| `veilgrant_preview_payment` | Check an amount such as `"3.50"` against the current budget. |
| `veilgrant_pay` | Submit an authorized test payment with an amount and a unique `requestId`. Reuse that ID and amount after an interruption. |
| `veilgrant_payment_status` | Check whether a recorded request is pending, confirmed or reverted. |

The payment destination always comes from the encrypted backup and the on-chain authorization. The connector keeps the signed transaction in its local journal before broadcasting, so retrying the same request can recover or rebroadcast the original transaction. The response includes the Sepolia transaction hash. A pending response calls for a status check using the same request ID.
