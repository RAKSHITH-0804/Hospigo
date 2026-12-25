export type ActivityItem = {
  id: string;
  at: string;
  actorName: string | null;
  actorRole: string | null;
  /** Hospital view only. */
  branch?: string | null;
  /** HQ view only. */
  hospital?: string | null;
  module: string | null;
  action: string;
  actionType: string;
  result: string;
  statusCode: number | null;
  entityType: string;
  /** Hospital view only: a UHID or a bill number. HQ never receives it. */
  entityLabel?: string | null;
  /** "METHOD /path" with no ids, when the central log wrote the line. */
  route?: string | null;
  /** Why a refused request was refused, in codes (never text). */
  errorCode?: string;
  reason?: string;
  field?: string;
  /** A fixed code that says more about a line than its action does. */
  note?: string;
};

export type ActivityPage = {
  scope?: 'HOSPITAL' | 'BRANCHES';
  items: ActivityItem[];
  nextCursor: string | null;
};

export type ActivityFiltersPayload = {
  scope?: 'HOSPITAL' | 'BRANCHES';
  modules: string[];
  actionTypes: string[];
  results: string[];
  branches?: Array<{ id: string; name: string }>;
  hospitals?: Array<{ id: string; name: string }>;
  users: Array<{ id: string; name: string }>;
  roles: Array<{ code: string; name: string }>;
};

export type ActivityQuery = {
  hospital?: string;
  user?: string;
  role?: string;
  module?: string;
  type?: string;
  result?: string;
  branch?: string;
  from?: string;
  to?: string;
  q?: string;
  cursor?: string;
};
