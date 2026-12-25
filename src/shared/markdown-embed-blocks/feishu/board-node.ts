import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** A count that something is repeated by; one that makes no sense is as good as none. */
const count = (most: number) => z.number().int().min(0).max(most).optional().catch(undefined)

const textStyle = lazyZodSchema(() =>
  z.looseObject({
    font_weight: z.string().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    line_through: z.boolean().optional(),
    text_color: z.string().optional(),
    text_background_color: z.string().optional()
  })
)

const textPart = lazyZodSchema(() =>
  z.looseObject({
    text: z.string().optional(),
    /** Feishu's own spelling. */
    herf: z.string().optional(),
    text_style: textStyle.optional()
  })
)

const nodeText = lazyZodSchema(() =>
  textStyle.extend({
    text: z.string().optional(),
    font_size: z.number().optional(),
    horizontal_align: z.string().optional(),
    vertical_align: z.string().optional(),
    rich_text: z
      .looseObject({
        paragraphs: z.array(
          z.looseObject({
            paragraph_type: z.number().optional(),
            indent: count(100),
            list_begin_index: count(10_000),
            quote: z.boolean().optional(),
            elements: z.array(
              z.looseObject({
                text_element: textPart.optional(),
                link_element: textPart.optional()
              })
            )
          })
        )
      })
      .optional()
  })
)

const connectorEnd = lazyZodSchema(() =>
  z.looseObject({
    arrow_style: z.string().optional(),
    attached_object: z.looseObject({ id: z.string().optional() }).optional(),
    /** On the board, not in its node. */
    position: z.looseObject({ x: z.number(), y: z.number() }).optional()
  })
)

const cornerRadius = lazyZodSchema(() =>
  z.looseObject({
    top_left: z.number().optional(),
    top_right: z.number().optional(),
    bottom_left: z.number().optional(),
    bottom_right: z.number().optional()
  })
)

const boardNode = lazyZodSchema(() =>
  z.looseObject({
    id: z.string(),
    type: z.string(),
    parent_id: z.string().optional(),
    x: z.number().default(0),
    y: z.number().default(0),
    width: z.number(),
    height: z.number(),
    text: nodeText.optional(),
    section: z.looseObject({ title: z.string().optional() }).optional(),
    style: z
      .looseObject({
        border_width: z.string().optional(),
        border_style: z.string().optional(),
        border_dasharrays: z.array(z.number()).optional(),
        border_radius: cornerRadius.optional()
      })
      .optional(),
    composite_shape: z.looseObject({ type: z.string().optional() }).optional(),
    sticky_note: z.looseObject({ show_author_info: z.boolean().optional() }).optional(),
    image: z.looseObject({ token: z.string().optional() }).optional(),
    connector: z
      .looseObject({
        shape: z.string().optional(),
        caption_position: z.number().min(0).max(1).optional().catch(undefined),
        captions: z.looseObject({ data: z.array(nodeText) }).optional(),
        start: connectorEnd.optional(),
        end: connectorEnd.optional()
      })
      .optional()
  })
)

/** The parts of a whiteboard node, as Feishu's open platform writes it, that drawing it takes. */
export type FeishuBoardNode = z.infer<typeof boardNode>
export type FeishuBoardText = z.infer<typeof nodeText>

const board = lazyZodSchema(() => z.looseObject({ nodes: z.array(z.unknown()) }))

/** The nodes in a `raw` export. One that is not written as expected is left out. */
export function readFeishuBoardNodes(raw: unknown): FeishuBoardNode[] {
  const parsed = board.safeParse(raw)
  return parsed.success
    ? parsed.data.nodes.flatMap((node) => boardNode.safeParse(node).data ?? [])
    : []
}
