import { Check, Clipboard, Download, KeyRound, Loader2, ShieldX, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { createBulkCliToken, fetchBulkCliTokens, revokeBulkCliToken, type BulkCliToken } from "./lib/api";

const command = (value: string) => <code>{value}</code>;

export function BulkCliGuide() {
  const [tokens, setTokens] = useState<BulkCliToken[]>([]);
  const [name, setName] = useState("Bulk import operator");
  const [days, setDays] = useState(30);
  const [secret, setSecret] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const refresh = async () => { try { setTokens((await fetchBulkCliTokens()).tokens); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load CLI tokens."); } finally { setBusy(false); } };
  useEffect(() => { void refresh(); }, []);
  const create = async () => {
    setBusy(true); setSecret(""); setMessage("");
    try { const result = await createBulkCliToken(name, days); setSecret(result.secret); setMessage("Token created. Copy it now; Atlas will not show it again."); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not create token."); }
    finally { setBusy(false); }
  };
  const revoke = async (id: string) => { if (!window.confirm("Revoke this CLI token immediately?")) return; await revokeBulkCliToken(id); await refresh(); };

  return <div className="cli-guide">
    <section className="cli-hero"><div><span className="eyebrow ds-eyebrow">Operator package</span><h3>Atlas Bulk Import CLI</h3><p>Upload folder queues without distributing the Supabase service-role key. Each credential is hashed, expires automatically, and can be revoked here.</p></div><a className="ds-button ds-button--primary" href="/atlas-bulk-cli.mjs" download><Download size={16} />Download CLI</a></section>

    <div className="cli-guide-grid">
      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Access</span><h3>Create a revocable token</h3></div><KeyRound size={18} /></div>
        <label className="cli-field"><span>Token name</span><input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} /></label>
        <label className="cli-field"><span>Expires after</span><select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>1 year</option></select></label>
        <button className="ds-button ds-button--primary" disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? <Loader2 className="spin" size={15} /> : <KeyRound size={15} />}Create token</button>
        {secret && <div className="cli-secret"><strong>Copy this token now</strong><code>{secret}</code><button className="ds-button secondary-action" onClick={() => void navigator.clipboard.writeText(secret)}><Clipboard size={15} />Copy</button></div>}
        {message && <p className="pipeline-save-message">{message}</p>}
      </section>

      <section className="pipeline-card"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Credentials</span><h3>Issued tokens</h3></div><ShieldX size={18} /></div>
        <div className="cli-token-list">{tokens.length === 0 ? <p>No CLI tokens have been issued.</p> : tokens.map((token) => <article key={token.id}><div><strong>{token.name}</strong><small>{token.token_prefix}… · expires {token.expires_at ? new Date(token.expires_at).toLocaleDateString() : "never"}</small><small>{token.last_used_at ? `Last used ${new Date(token.last_used_at).toLocaleString()}` : "Never used"}</small></div>{token.revoked_at ? <span className="ds-pill">Revoked</span> : <button className="ds-button secondary-action" onClick={() => void revoke(token.id)}>Revoke</button>}</article>)}</div>
      </section>
    </div>

    <section className="cli-docs"><div className="pipeline-card__heading"><div><span className="eyebrow ds-eyebrow">Documentation</span><h3>Complete operator guide</h3></div><Terminal size={18} /></div>
      <ol>
        <li><strong>Prepare the machine.</strong><p>Install Node.js 20 or newer and place {command("atlas-bulk-cli.mjs")} somewhere convenient. Keep each queue in its own subfolder; nested folders are supported.</p></li>
        <li><strong>Start the engine.</strong><p>Open <em>Admin Console → Worker controls</em> and choose <em>Start engine</em>. The CLI refuses new uploads while the engine is Off or Draining.</p></li>
        <li><strong>Configure access.</strong><pre>{`$env:ATLAS_URL="https://your-atlas-domain.vercel.app"\n$env:ATLAS_CLI_TOKEN="atlas_cli_copy_your_token_here"`}</pre><p>PowerShell environment variables last for the current terminal session. You can instead pass {command("--url")} and {command("--token")} to each command.</p></li>
        <li><strong>Find the job ID.</strong><pre>{`node atlas-bulk-cli.mjs list`}</pre><p>This lists engine state, recent imports, and available job posting IDs.</p></li>
        <li><strong>Test the folder.</strong><pre>{`node atlas-bulk-cli.mjs upload "C:\\resumes" --job <job-id> --dry-run`}</pre><p>The dry run scans PDFs without creating database or Storage records. PDFs must be non-empty and no larger than 8 MB.</p></li>
        <li><strong>Run the upload.</strong><pre>{`node atlas-bulk-cli.mjs upload "C:\\resumes" --job <job-id> --concurrency 12`}</pre><p>The CLI creates one queue per subfolder, prints the import ID, uploads through short-lived signed URLs, and hands processing to the bulk engine. Increase or decrease upload concurrency as the connection allows.</p></li>
        <li><strong>Monitor progress.</strong><pre>{`node atlas-bulk-cli.mjs status --import-id <import-id>`}</pre><p>Use the import ID printed at startup. The Pipeline dashboard provides worker, OpenAI, and throughput detail.</p></li>
        <li><strong>Wind down.</strong><p>Choose <em>Drain &amp; stop</em> to reject new imports, finish registered work, and switch Off automatically. Use <em>Stop now</em> only when dispatch must halt immediately; submitted OpenAI work remains resumable.</p></li>
      </ol>
      <div className="cli-callout"><Check size={17} /><p><strong>Security:</strong> revoke a token immediately if it is copied to the wrong machine. Atlas stores only its SHA-256 hash, so the original secret cannot be recovered.</p></div>
    </section>
  </div>;
}
