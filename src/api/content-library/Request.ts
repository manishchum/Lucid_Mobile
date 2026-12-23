import { apiFetch, API_BASE_URL } from "../client";
import {
  ContentCategoriesResponse,
  ContentItemsResponse,
  CreateShareLinkPayload,
  CreateShareLinkResponse,
  ResolveShareLinkResponse,
} from "./Dto";

const CONTENT_LIBRARY_URL = `${API_BASE_URL}/content-library`;

export const getContentCategories = async (
  companyId?: string | null,
): Promise<ContentCategoriesResponse> => {
  return apiFetch<ContentCategoriesResponse>(`${CONTENT_LIBRARY_URL}/categories`, {
    method: "GET",
    companyId: companyId ?? undefined,
  });
};

export const getContentItems = async (
  categoryId?: string,
  companyId?: string | null,
): Promise<ContentItemsResponse> => {
  const url = new URL(`${CONTENT_LIBRARY_URL}/items`);
  if (categoryId) {
    url.searchParams.append("category_id", categoryId);
  }

  return apiFetch<ContentItemsResponse>(url.toString(), {
    method: "GET",
    companyId: companyId ?? undefined,
  });
};

export const createShareLink = async (
  payload: CreateShareLinkPayload,
  companyId?: string | null,
): Promise<CreateShareLinkResponse> => {
  return apiFetch<CreateShareLinkResponse>(`${CONTENT_LIBRARY_URL}/share-links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    companyId: companyId ?? undefined,
  });
};

export const resolveShareLink = async (
  token: string,
  companyId?: string | null,
): Promise<ResolveShareLinkResponse> => {
  return apiFetch<ResolveShareLinkResponse>(
    `${CONTENT_LIBRARY_URL}/share-links/${encodeURIComponent(token)}`,
    { method: "GET", companyId: companyId ?? undefined },
  );
};
