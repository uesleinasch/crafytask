import Mention, { type MentionNodeAttrs } from '@tiptap/extension-mention'
import type { SuggestionOptions } from '@tiptap/suggestion'
import {
  MENTION_MAX_QUERY,
  mentionText,
  type MentionGroup,
  type MentionItem
} from '@shared/mentions'
import { createSuggestionRenderer } from '../suggestionPopup'
import { MentionList } from './MentionList'

// Depois de uma busca terminada em espaço sem resultado, nenhuma continuação dela acha nada.
let deadQuery: string | null = null

export const MentionExtension = Mention.extend({
  addAttributes() {
    return {
      id: { default: null },
      label: { default: null },
      entityType: { default: null }
    }
  }
}).configure({
  HTMLAttributes: { class: 'mention' },
  renderText({ node }) {
    return mentionText(node.attrs.label ?? '')
  },
  renderHTML({ options, node }) {
    return ['span', options.HTMLAttributes, mentionText(node.attrs.label ?? '')]
  },
  suggestion: {
    char: '@',
    allowSpaces: true,
    allow: ({ state, range }) => {
      const $from = state.doc.resolve(range.from)
      if (!$from.parent.type.contentMatch.matchType(state.schema.nodes.mention)) return false
      const query = state.doc.textBetween(range.from + 1, range.to)
      return (
        query.length <= MENTION_MAX_QUERY && !(deadQuery !== null && query.startsWith(deadQuery))
      )
    },
    items: async ({ query }): Promise<MentionGroup[]> => {
      const groups = await window.api.searchMentions(query)
      if (!groups.length && /\s$/.test(query)) deadQuery = query
      return groups
    },
    command: ({ editor, range, props }) => {
      const entry = props as unknown as MentionItem
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          { type: 'mention', attrs: { id: entry.id, label: entry.label, entityType: entry.type } },
          { type: 'text', text: ' ' }
        ])
        .run()
    },
    // a lista entrega o MentionItem ao command acima, não os attrs do nó
    render: createSuggestionRenderer<MentionGroup, MentionItem>(
      MentionList
    ) as unknown as SuggestionOptions<MentionGroup, MentionNodeAttrs>['render']
  }
})
