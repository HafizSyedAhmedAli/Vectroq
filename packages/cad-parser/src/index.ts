export * from "./polygon";
export * from "./dxf-to-geometry";
export * from "./parse-dxf";
export * from "./report";
export * from "./units";
export * from "./orientation";
export * from "./rotate-entities";
export * from "./normalize-orientation";
export * from "./topology";
export * from "./room-topology";
export * from "./provenance";
export { dedupeWithAliases } from "./line-plan";
export type { DedupeAlias, DedupeWithAliases } from "./line-plan";
export {
  MAX_ROOM_GRID_CELLS,
  ROOM_GRID_TOO_LARGE,
  RoomGridTooLargeError,
  isRoomGridTooLargeError,
  roomGridSize,
  safeCellCount,
} from "./room-grid";
export type { CoordinateQuantizer, RoomGridSize } from "./room-grid";
