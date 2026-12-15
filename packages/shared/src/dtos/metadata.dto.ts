// packages/shared/src/dtos/metadata.dto.ts

import type PaginationHelper from '../utils/pagination.util';

/** Metadata que puede llegar incompleta desde un repositorio o un service. */
export type MetadataInput = Partial<PaginationHelper.ListMetadata>;

/**
 * Metadata tal como sale en la respuesta. `sortBy` y `order` pueden ser null: hay listas que no
 * se ordenan (`buildListMetadata` siempre los trae, pero un service puede armar la metadata a mano).
 */
export interface Metadata {
  totalItems: number;
  totalPages: number;
  page: number;
  limit: number;
  sortBy: string | null;
  order: PaginationHelper.Order | null;
  filters: PaginationHelper.Filters;
}

/**
 * Metadata de paginación estándar para todas las listas.
 * Nunca construir este objeto a mano en un DTO: usar MetadataDTO.build.
 */
export const MetadataDTO = {
  build(metadata: MetadataInput = {}): Metadata {
    return {
      totalItems: metadata.totalItems ?? 0,
      totalPages: metadata.totalPages ?? 0,
      page: metadata.page ?? 1,
      limit: metadata.limit ?? 0,
      sortBy: metadata.sortBy ?? null,
      order: metadata.order ?? null,
      filters: metadata.filters ?? {}
    };
  }
};

/**
 * Construye la respuesta { data, metadata } de una lista paginada.
 * @param mapper componente DTO de cada fila
 */
export const ListResponseDTO = <Row, Out>(
  rows: Row[] | null | undefined,
  metadata: MetadataInput,
  mapper: (row: Row) => Out
): { data: Out[]; metadata: Metadata } => ({
  data: Array.isArray(rows) ? rows.map(mapper) : [],
  metadata: MetadataDTO.build(metadata)
});
