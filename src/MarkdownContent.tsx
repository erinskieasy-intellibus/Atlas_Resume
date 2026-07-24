import ReactMarkdown from "react-markdown";

interface MarkdownContentProps {
  children: string;
  className?: string;
}

const YOUTUBE_DIRECTIVE = /^\s*\{\{youtube:\s*(https?:\/\/[^\s}]+)\s*\}\}\s*$/im;

const getYoutubeEmbedUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    let videoId = "";

    if (hostname === "youtu.be") {
      videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    } else if (hostname === "youtube.com" || hostname === "m.youtube.com") {
      if (url.pathname === "/watch") videoId = url.searchParams.get("v") || "";
      if (url.pathname.startsWith("/embed/") || url.pathname.startsWith("/shorts/")) {
        videoId = url.pathname.split("/")[2] || "";
      }
    }

    return /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${videoId}`
      : null;
  } catch {
    return null;
  }
};

export function MarkdownContent({ children, className = "" }: MarkdownContentProps) {
  const blocks: Array<{ kind: "markdown"; value: string } | { kind: "youtube"; value: string }> = [];
  let remaining = children;

  while (remaining) {
    const match = YOUTUBE_DIRECTIVE.exec(remaining);
    if (!match || match.index === undefined) {
      blocks.push({ kind: "markdown", value: remaining });
      break;
    }

    const before = remaining.slice(0, match.index);
    if (before.trim()) blocks.push({ kind: "markdown", value: before });
    blocks.push({ kind: "youtube", value: match[1] });
    remaining = remaining.slice(match.index + match[0].length);
  }

  return (
    <div className={`atlas-markdown ${className}`.trim()}>
      {blocks.map((block, index) => {
        if (block.kind === "markdown") {
          return <ReactMarkdown key={`markdown-${index}`}>{block.value}</ReactMarkdown>;
        }

        const embedUrl = getYoutubeEmbedUrl(block.value);
        return embedUrl ? (
          <div className="atlas-youtube" key={`youtube-${embedUrl}-${index}`}>
            <iframe
              src={embedUrl}
              title="YouTube help video"
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
        ) : (
          <p className="atlas-video-error" key={`youtube-error-${index}`}>
            This YouTube video link is invalid.
          </p>
        );
      })}
    </div>
  );
}
