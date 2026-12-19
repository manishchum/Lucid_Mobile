export interface ContentCategory {
  id: string;
  name: string;
  company_id: string;
  created_at: string;
  /** True when the folder is limited to specific user functions (set by managers). */
  restricted?: boolean;
  /** Only returned to managers/admins. */
  function_ids?: string[];
}

export interface ContentItem {
  id: string;
  category_id: string;
  company_id: string;
  title: string;
  description: string;
  file_url: string;
  file_type: string;
  file_size: number;
  uploaded_by: string;
  created_at: string;
}

export interface ContentCategoriesResponse {
  success: boolean;
  data: ContentCategory[];
}

export interface ContentItemsResponse {
  success: boolean;
  data: ContentItem[];
}

export type ShareLinkType = "file" | "bundle" | "folder";

export interface CreateShareLinkPayload {
  item_ids?: string[];
  category_id?: string;
}

export interface CreateShareLinkResponse {
  success: boolean;
  data: { token: string; url: string; link_type: ShareLinkType };
}

export interface ResolvedShareLink {
  link_type: ShareLinkType;
  title: string;
  items: ContentItem[];
  /** Files in a bundle link that this user's function can't access (not listed). */
  hidden_count: number;
}

export interface ResolveShareLinkResponse {
  success: boolean;
  data: ResolvedShareLink;
}
