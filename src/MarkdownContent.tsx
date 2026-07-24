import ReactMarkdown from "react-markdown";

interface MarkdownContentProps {
  children: string;
  className?: string;
}

export function MarkdownContent({ children, className = "" }: MarkdownContentProps) {
  return (
    <div className={`atlas-markdown ${className}`.trim()}>
      <ReactMarkdown>{children}</ReactMarkdown>
    </div>
  );
}
