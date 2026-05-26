import { z } from "zod";
import { LIMITS } from "./types";

/**
 * Server-side input validation. Every payload coming from a client passes through
 * one of these schemas; on failure we drop the event and log a generic warning.
 */

const pointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

const baseObjectShape = {
  id: z.string().min(1).max(64),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z
    .number()
    .finite()
    .min(-LIMITS.MAX_OBJECT_DIMENSION)
    .max(LIMITS.MAX_OBJECT_DIMENSION),
  height: z
    .number()
    .finite()
    .min(-LIMITS.MAX_OBJECT_DIMENSION)
    .max(LIMITS.MAX_OBJECT_DIMENSION),
  rotation: z.number().finite().min(-720).max(720),
  stroke: z.string().max(32),
  fill: z.string().max(32),
  strokeWidth: z.number().finite().min(0).max(200),
  opacity: z.number().min(0).max(1),
  createdBy: z.string().min(1).max(64),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
};

const pathObjectSchema = z.object({
  ...baseObjectShape,
  type: z.enum(["pencil", "highlighter"]),
  points: z.array(pointSchema).max(LIMITS.MAX_POINTS_PER_PATH),
});

const shapeObjectSchema = z.object({
  ...baseObjectShape,
  type: z.enum(["rectangle", "ellipse", "line", "arrow"]),
});

const textObjectSchema = z.object({
  ...baseObjectShape,
  type: z.literal("text"),
  text: z.string().max(LIMITS.MAX_TEXT),
  fontSize: z.number().min(4).max(400),
});

const stickyObjectSchema = z.object({
  ...baseObjectShape,
  type: z.literal("sticky"),
  text: z.string().max(LIMITS.MAX_TEXT),
  fontSize: z.number().min(4).max(400),
});

export const boardObjectSchema = z.discriminatedUnion("type", [
  pathObjectSchema,
  shapeObjectSchema,
  textObjectSchema,
  stickyObjectSchema,
]);

export const cursorMoveSchema = z.object({
  cursor: pointSchema.nullable(),
});

export const selectionSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).max(500),
});

export const objectIdSchema = z.object({
  id: z.string().min(1).max(64),
});

export const objectIdsSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export const commentSchema = z.object({
  objectId: z.string().min(1).max(64),
  text: z.string().min(1).max(LIMITS.MAX_COMMENT),
});

export const joinRoomSchema = z.object({
  roomId: z.string().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1).max(LIMITS.MAX_NAME),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  avatar: z.string().max(8).optional(),
});

export const createRoomSchema = z.object({
  name: z.string().min(1).max(LIMITS.MAX_NAME).optional(),
});

/**
 * Voice/video signaling payload. Bounded so a misbehaving peer can't push
 * arbitrary blobs through the relay. The `data` field carries an SDP or
 * ICE-candidate JSON string already serialized by the client.
 */
export const voiceSignalSchema = z.object({
  to: z.string().min(1).max(64),
  kind: z.enum(["offer", "answer", "ice", "mic", "camera"]),
  // Up to 64 KB of signaling payload; SDP and ICE blobs are typically a few KB.
  data: z.string().max(64 * 1024).nullable().optional(),
});

export const callMediaStateSchema = z.object({
  micEnabled: z.boolean().optional(),
  cameraEnabled: z.boolean().optional(),
});
