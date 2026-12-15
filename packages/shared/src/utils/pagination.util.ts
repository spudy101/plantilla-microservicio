// packages/shared/src/utils/pagination.util.ts

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

/**
 * Helper de paginación, ordenamiento y filtros desde req.query.
 */
class PaginationHelper {
  /** Lee page/limit/sortBy/order de la query, con topes y valores por defecto. */
  static getPaginationParams(query: PaginationHelper.QueryLike = {}): PaginationHelper.Params {
    const page = Math.max(1, Number.parseInt(String(query.page), 10) || 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(String(query.limit), 10) || DEFAULT_LIMIT));
    const offset = (page - 1) * limit;
    // Una query repetida (?sortBy=a&sortBy=b) llega como array: cae al default, igual que antes
    // (el whitelist del repositorio ya lo descartaba).
    const sortBy = typeof query.sortBy === 'string' && query.sortBy !== '' ? query.sortBy : 'created_at';
    const order = String(query.order ?? 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    return { page, limit, offset, sortBy, order };
  }

  /** Filtros permitidos desde query ('true'/'false' → boolean). */
  static buildFilters(query: PaginationHelper.QueryLike = {}, allowedFilters: readonly string[] = []): PaginationHelper.Filters {
    const filters: PaginationHelper.Filters = {};
    for (const key of allowedFilters) {
      const value = query[key];
      if (value === undefined) {
        continue;
      }
      if (value === 'true' || value === true) {
        filters[key] = true;
      } else if (value === 'false' || value === false) {
        filters[key] = false;
      } else {
        filters[key] = value;
      }
    }
    return filters;
  }

  /**
   * Metadata estándar de listas. Siempre: totalItems, page, limit, sortBy, order, filters.
   */
  static buildListMetadata(
    count: number,
    paginationParams: PaginationHelper.Params,
    filters: PaginationHelper.Filters = {},
    searchTerm: string | null = null
  ): PaginationHelper.ListMetadata {
    return {
      totalItems: count,
      totalPages: Math.ceil(count / paginationParams.limit),
      page: paginationParams.page,
      limit: paginationParams.limit,
      sortBy: paginationParams.sortBy,
      order: paginationParams.order,
      filters: searchTerm ? { search: searchTerm, ...filters } : filters
    };
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace PaginationHelper {
  /** `req.query` de Express, sin atarse a su tipo (los valores llegan como string o array). */
  export type QueryLike = Record<string, unknown>;

  export type Order = 'ASC' | 'DESC';

  export interface Params {
    page: number;
    limit: number;
    offset: number;
    sortBy: string;
    order: Order;
  }

  export type Filters = Record<string, unknown>;

  export interface ListMetadata {
    totalItems: number;
    totalPages: number;
    page: number;
    limit: number;
    sortBy: string;
    order: Order;
    filters: Filters;
  }
}

export = PaginationHelper;
