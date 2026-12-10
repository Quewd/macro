import type { DocumentGeometry } from '@quewd/graphics';
export type CanvasEmbedViewProps = {
  geometry: DocumentGeometry;
  active: boolean;
  onExit: () => void;
};
