import { Check, FilePlus2, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  emptyContentPageInput,
  type ContentPage,
  type ContentPageInput
} from "../shared/contentPage";
import { fetchAdminContentPages, saveContentPage } from "./lib/api";
import { MarkdownEditor } from "./MarkdownEditor";

const pageToInput = (page: ContentPage): ContentPageInput => ({
  slug: page.slug,
  title: page.title,
  summary: page.summary,
  bodyMarkdown: page.bodyMarkdown,
  contentType: page.contentType,
  sortOrder: page.sortOrder,
  published: page.published
});

export function ContentManager() {
  const [pages, setPages] = useState<ContentPage[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<ContentPageInput>(emptyContentPageInput);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (preferredId = "") => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchAdminContentPages();
      setPages(result.pages);
      const selected = result.pages.find((page) => page.id === preferredId) ?? result.pages[0];
      setSelectedId(selected?.id || "");
      setDraft(selected ? pageToInput(selected) : emptyContentPageInput());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Content pages could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load("");
  }, [load]);

  const selectPage = (page: ContentPage) => {
    setSelectedId(page.id);
    setDraft(pageToInput(page));
    setMessage("");
    setError("");
  };

  const newArticle = () => {
    setSelectedId("");
    setDraft({ ...emptyContentPageInput(), contentType: "support", sortOrder: (pages.length + 1) * 10 });
    setMessage("");
    setError("");
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await saveContentPage(draft, selectedId || undefined);
      setSelectedId(result.page.id);
      setDraft(pageToInput(result.page));
      setMessage("Content saved.");
      await load(result.page.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Content could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="content-manager">
      <aside className="content-manager__list">
        <div className="content-manager__list-actions">
          <button className="ds-button" type="button" onClick={newArticle}>
            <FilePlus2 /><span>New article</span>
          </button>
          <button className="ds-button" type="button" onClick={() => void load(selectedId)} disabled={loading} aria-label="Refresh content">
            {loading ? <Loader2 className="spin" /> : <RefreshCw />}
          </button>
        </div>
        <nav aria-label="Managed content pages">
          {pages.map((page) => (
            <button
              className={page.id === selectedId ? "is-active" : ""}
              type="button"
              key={page.id}
              onClick={() => selectPage(page)}
            >
              <strong>{page.title}</strong>
              <span>{page.contentType} · {page.published ? "Published" : "Draft"}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="content-manager__editor" aria-label="Content editor">
        <div className="form-grid">
          <label className="field ds-field">
            <span className="ds-field__label">Title</span>
            <input className="ds-field__control" value={draft.title} maxLength={160} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} />
          </label>
          <label className="field ds-field">
            <span className="ds-field__label">Slug</span>
            <input className="ds-field__control" value={draft.slug} maxLength={100} placeholder="help-article-name" onChange={(event) => setDraft((current) => ({ ...current, slug: event.target.value.toLowerCase().replace(/\s+/g, "-") }))} />
          </label>
          <label className="field ds-field">
            <span className="ds-field__label">Content type</span>
            <select className="ds-field__control" value={draft.contentType} onChange={(event) => setDraft((current) => ({ ...current, contentType: event.target.value === "legal" ? "legal" : "support" }))}>
              <option value="support">Support article</option>
              <option value="legal">Legal page</option>
            </select>
          </label>
          <label className="field ds-field">
            <span className="ds-field__label">Sort order</span>
            <input className="ds-field__control" type="number" min={0} max={100000} value={draft.sortOrder} onChange={(event) => setDraft((current) => ({ ...current, sortOrder: Number(event.target.value) }))} />
          </label>
          <label className="field ds-field ds-field--full">
            <span className="ds-field__label">Summary</span>
            <input className="ds-field__control" value={draft.summary} maxLength={500} onChange={(event) => setDraft((current) => ({ ...current, summary: event.target.value }))} />
          </label>
          <MarkdownEditor
            label="Page content"
            value={draft.bodyMarkdown}
            onChange={(bodyMarkdown) => setDraft((current) => ({ ...current, bodyMarkdown }))}
            placeholder="Write the article in Markdown…"
            allowYoutube
            allowTextImport
          />
          <label className="content-manager__published">
            <input type="checkbox" checked={draft.published} onChange={(event) => setDraft((current) => ({ ...current, published: event.target.checked }))} />
            <span>Published and visible to readers</span>
          </label>
        </div>
        <div className="content-manager__save-row">
          <div>
            {error && <span className="content-manager__error" role="alert"><TriangleAlert />{error}</span>}
            {message && <span className="content-manager__success" role="status"><Check />{message}</span>}
          </div>
          <button className="ds-button ds-button--primary" type="button" onClick={() => void save()} disabled={saving || !draft.title.trim() || !draft.slug.trim()}>
            {saving ? <Loader2 className="spin" /> : <Check />}
            <span>{saving ? "Saving" : "Save content"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
