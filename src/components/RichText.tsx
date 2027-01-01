import React from 'react';

/**
 * Strictly validates Markdown link URLs.
 * Allows ONLY https:// URLs with no embedded credentials or control characters.
 * Rejects javascript:, data:, vbscript:, file:, http:, and protocol-relative URLs.
 */
export function sanitizeMarkdownUrl(raw: string): string | null {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned || cleaned.startsWith('//')) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Strips non-printable control characters while preserving tabs and newlines.
 */
export function sanitizePlainMarkdownText(raw: string): string {
  return String(raw || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches [label](url), `code`, **bold**, or *italic* with zero raw HTML injection
  const regex = /(\[([^\]\n]{1,120})\]\(([^)\s]{1,500})\)|`[^`\n]{1,160}`|\*\*[^*\n]{1,200}\*\*|\*[^*\n]{1,200}\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('[')) {
      const label = match[2] || '';
      const safeHref = sanitizeMarkdownUrl(match[3] || '');
      if (safeHref) {
        nodes.push(
          <a
            key={`a-${key++}`}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-[#DFB46B] underline decoration-[#C89B54]/70 underline-offset-2 hover:text-[#F5E6C8]"
          >
            {label}
          </a>,
        );
      } else {
        // Unsafe scheme (e.g., javascript:, data:) rendered strictly as inert plain text
        nodes.push(label || token);
      }
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="rounded bg-[#1B1E25] px-1 py-0.5 font-mono text-[0.9em] text-[#E6E2D8]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-[#F3EFE6]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i-${key++}`} className="italic text-[#DFB46B]">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const safeText = sanitizePlainMarkdownText(text);
  const blocks = safeText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <div className={`space-y-2.5 ${className}`}>
      {blocks.map((block, bIdx) => {
        if (block.startsWith('### ')) {
          return (
            <h3 key={bIdx} className="font-display text-sm font-semibold text-[#DFB46B]">
              {renderInline(block.slice(4))}
            </h3>
          );
        }

        const lines = block
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        const isBulletList = lines.every((l) => /^(-|\*|•|\d+\.)\s+/.test(l));
        if (isBulletList) {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-1">
              {lines.map((line, lIdx) => {
                const cleaned = line.replace(/^(-|\*|•|\d+\.)\s+/, '');
                return (
                  <li key={lIdx} className="flex gap-2 leading-relaxed">
                    <span className="text-[#C89B54]" aria-hidden="true">
                      •
                    </span>
                    <span>{renderInline(cleaned)}</span>
                  </li>
                );
              })}
            </ul>
          );
        }

        return (
          <p key={bIdx} className="leading-relaxed">
            {lines.map((line, lIdx) => (
              <React.Fragment key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInline(line)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
