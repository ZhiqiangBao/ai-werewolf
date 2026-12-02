/** Shared by the SVG and Canvas renderers for the illustrated seat emblems. */
export const EMBLEM_SIZE = 64;
export interface EmblemLayer {
  path: string;
  fill?: string;
  stroke?: string;
  width?: number;
}
