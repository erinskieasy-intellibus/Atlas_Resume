import { BookOpen, FileText, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { ContentPage, FooterContentView } from "../shared/contentPage";
import { fetchContentPages } from "./lib/api";
import { MarkdownContent } from "./MarkdownContent";

interface ContentWorkspaceProps {
  view: FooterContentView;
}

export function ContentWorkspace({ view }: ContentWorkspaceProps) {
  const [pages, setPages] = useState<ContentPage[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    void fetchContentPages(view === "support" ? { contentType: "support" } : { slug: view })
      .then(({ pages: nextPages }) => {
        if (cancelled) return;
        setPages(nextPages);
        setSelectedId((current) =>
          nextPages.some((page) => page.id === current) ? current : nextPages[0]?.id || ""
        );
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Content could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [view]);

  const selectedPage = pages.find((page) => page.id === selectedId) ?? pages[0];

  if (loading) {
    return <div className="content-page-state" role="status"><Loader2 className="spin" /><span>Loading content…</span></div>;
  }

  if (error) {
    return <div className="content-page-state is-error" role="alert"><TriangleAlert /><span>{error}</span></div>;
  }

  if (!selectedPage) {
    return <div className="content-page-state"><FileText /><span>This page is not available yet.</span></div>;
  }

  return (
    <section className={`content-workspace ${view === "support" ? "is-support" : "is-legal"}`}>
      {view === "support" && (
        <aside className="help-navigation" aria-label="Help articles">
          <div className="help-navigation__heading">
            <BookOpen aria-hidden="true" />
            <div><span>Support</span><strong>Help Center</strong></div>
          </div>
          <nav>
            {pages.map((page) => (
              <button
                className={page.id === selectedPage.id ? "is-active" : ""}
                type="button"
                key={page.id}
                aria-current={page.id === selectedPage.id ? "page" : undefined}
                onClick={() => setSelectedId(page.id)}
              >
                <strong>{page.title}</strong>
                {page.summary && <span>{page.summary}</span>}
              </button>
            ))}
          </nav>
        </aside>
      )}

      <article className="content-article">
        <header>
          <span className="eyebrow ds-eyebrow">{view === "support" ? "Help article" : "Legal"}</span>
          <h1>{selectedPage.title}</h1>
          {selectedPage.summary && <p>{selectedPage.summary}</p>}
          <time dateTime={selectedPage.updatedAt}>
            Updated {new Date(selectedPage.updatedAt).toLocaleDateString()}
          </time>
        </header>
        <MarkdownContent>{selectedPage.bodyMarkdown}</MarkdownContent>
      </article>
    </section>
  );
}
