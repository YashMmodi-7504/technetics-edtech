import ReactMarkdown from "react-markdown";
import { cn } from "cn";

/**
 * Sanitised Markdown viewer. react-markdown never renders raw HTML (no
 * rehype-raw), so content from the API cannot inject markup or scripts.
 * Links open in a new tab without referrer/opener.
 */
export function Markdown({ children, className }: { children: string | null | undefined; className?: string }) {
  if (!children) return null;
  return (
    <div
      className={cn(
        "space-y-3 text-sm leading-relaxed break-words",
        "[&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold",
        "[&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5",
        "[&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono",
        "[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3",
        "[&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
        className,
      )}
    >
      <ReactMarkdown
        skipHtml
        components={{
          a: ({ href, children: linkChildren }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {linkChildren}
            </a>
          ),
          img: ({ alt }) => <span className="text-muted-foreground">[image: {alt ?? "untitled"}]</span>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Plain multi-line text (keeps line breaks, no markup). */
export function PlainText({ children, className }: { children: string | null | undefined; className?: string }) {
  if (!children) return null;
  return <p className={cn("text-sm leading-relaxed whitespace-pre-wrap break-words", className)}>{children}</p>;
}
