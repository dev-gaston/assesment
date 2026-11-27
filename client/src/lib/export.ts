import TurndownService from 'turndown';

let turndown: TurndownService | null = null;

export function htmlToMarkdown(html: string): string {
  turndown ??= new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  return turndown.turndown(html);
}

export function safeFilename(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .slice(0, 100) || 'document'
  );
}

export function downloadText(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
