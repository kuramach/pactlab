/** The usual path of a report; "Won’t fix" ends it early. */
export const STATUS_TRACK = ['NEW', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED'] as const;

export const isOpen = (status: string) => status !== 'RESOLVED' && status !== 'WONT_FIX';

export const statusBadge = (status: string) => (status === 'RESOLVED' ? 'calculation' : status === 'WONT_FIX' ? 'neutral' : 'draft');

/** The app page without its query string (which can carry search terms). */
export const pagePath = (page: string | null) => (page ? page.split('?')[0] : null);
