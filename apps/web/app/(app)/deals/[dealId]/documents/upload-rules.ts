/**
 * What the Documents uploader accepts, checked in the browser before any
 * bytes move and again in the server action (the API enforces the same
 * limits). Shared so a file is never accepted in one place and refused in
 * the other.
 */
export const TEXT_MAX_BYTES = 512 * 1024;
export const BINARY_MAX_BYTES = 10 * 1024 * 1024;

export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  // T-121: PowerPoint decks (a page per slide) and images (scans, photos, charts), read with the vision step.
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export const ACCEPT = '.pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.csv,.txt,.md,.zip';

/** A whole data room in one zip (T-098): unpacked on the server, every file inside uploaded on its own. */
export const ARCHIVE_MAX_BYTES = 10 * 1024 * 1024;
export const isArchive = (name: string) => /\.zip$/i.test(name);

export const UPLOAD_PROBLEMS = {
  'no-file': 'Choose a file to upload.',
  type: 'Upload a PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), image (.png, .jpg), CSV, text or Markdown file, or a .zip of them. Older .doc, .xls or .ppt files: save them as .docx, .xlsx or .pptx first.',
  'too-large': 'PDF, Office, image and zip files can be up to 10 MB; CSV, text and Markdown up to 512 KB.',
  rejected: 'The file was rejected — it may be empty, unreadable, password-protected or flagged by the virus scan.',
  unavailable: 'Uploads are not available in this environment.',
  failed: 'The upload did not reach Pactlab. Nothing was saved — try this file again.',
} as const;

export type UploadProblem = keyof typeof UPLOAD_PROBLEMS;

/** The content type to send, or why the file cannot be uploaded. */
export function checkFile(name: string, size: number): { contentType: string } | { problem: UploadProblem } {
  if (size === 0) return { problem: 'no-file' };
  if (isArchive(name)) return size > ARCHIVE_MAX_BYTES ? { problem: 'too-large' } : { contentType: 'application/zip' };
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return { problem: 'type' };
  if (size > (contentType.startsWith('text/') ? TEXT_MAX_BYTES : BINARY_MAX_BYTES)) return { problem: 'too-large' };
  return { contentType };
}

/** A sensible default data class from the file name; the user can change it before uploading. */
export function guessDataClass(name: string): 'BUSINESS' | 'FINANCIAL' {
  return /balance|financ|ledger|p&l|pnl|income|cash|extract|accounts|t-?12|budget/i.test(name) ? 'FINANCIAL' : 'BUSINESS';
}

/**
 * Hot deploys (T-205): an upload cut off in flight (a network error, or the server closing for a release) is
 * tried once more, automatically; a second failure is shown as it is. The document upload is one request with
 * no resumable path, and a retry of a file that did arrive comes back as a duplicate, so nothing is stored twice.
 */
export async function withOneRetry<T>(attempt: () => Promise<T>, failed: (result: T) => boolean, onRetry: () => void): Promise<T | null> {
  const once = async (): Promise<T | null> => {
    try {
      const result = await attempt();
      return failed(result) ? null : result;
    } catch {
      return null;
    }
  };
  const first = await once();
  if (first !== null) return first;
  onRetry();
  return once();
}
