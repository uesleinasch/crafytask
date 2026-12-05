import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import { useNavigate } from 'react-router-dom'
import type { JSONContent } from '@tiptap/core'
import type { NotesOwner } from '@shared/types'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import { GripVertical } from 'lucide-react'
import { buildExtensions } from './extensions'
import { BubbleToolbar } from './BubbleToolbar'
import { TableContextMenu } from './TableContextMenu'
import { saveOwnerNotes } from './notesOwner'
import { mentionRoute } from './mention/mentionRoute'

export interface TaskNotesEditorHandle {
  flushSave: () => Promise<void>
}

interface TaskNotesEditorProps {
  owner: NotesOwner | null
  save?: (notes: string) => Promise<void>
  placeholder?: string
  initialContent: JSONContent
  onSaved?: (notes: string) => void
  onChange?: () => void
  readOnly?: boolean
}

const DEBOUNCE_MS = 400

export const TaskNotesEditor = forwardRef<TaskNotesEditorHandle, TaskNotesEditorProps>(
  function TaskNotesEditor(
    { owner, save, placeholder, initialContent, onSaved, onChange, readOnly = false },
    ref
  ) {
    const kind = owner?.kind
    const id = owner?.id
    const saveRef = useRef(save)
    saveRef.current = save
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const pendingDocRef = useRef<Editor['state']['doc'] | null>(null)
    const onChangeRef = useRef(onChange)
    onChangeRef.current = onChange
    const onSavedRef = useRef(onSaved)
    onSavedRef.current = onSaved
    const navigate = useNavigate()
    const navigateRef = useRef(navigate)
    navigateRef.current = navigate

    const writeNotes = useCallback(
      (notes: string): Promise<void> => {
        if (saveRef.current) return saveRef.current(notes)
        return kind && id ? saveOwnerNotes({ kind, id }, notes) : Promise.resolve()
      },
      [kind, id]
    )

    const editor = useEditor(
      {
        extensions: buildExtensions(kind && id ? { kind, id } : null, placeholder),
        content: initialContent,
        editable: !readOnly,
        editorProps: {
          attributes: { class: 'notes-editor-content p-5 min-h-[200px] focus:outline-none' },
          handleClickOn: (view, _pos, node) => {
            if (node.type.name !== 'mention') return false
            const route = mentionRoute(node.attrs.entityType, node.attrs.id)
            if (!route) return false
            if (!view.editable) {
              navigateRef.current(route)
              return true
            }
            if (debounceRef.current) clearTimeout(debounceRef.current)
            pendingDocRef.current = null
            const notes = JSON.stringify(view.state.doc.toJSON())
            writeNotes(notes)
              .catch((e) => console.error('Falha ao salvar notas:', e))
              .finally(() => navigateRef.current(route))
            return true
          }
        },
        onUpdate: ({ editor }) => {
          onChangeRef.current?.()
          if (debounceRef.current) clearTimeout(debounceRef.current)
          pendingDocRef.current = editor.state.doc
          debounceRef.current = setTimeout(() => {
            pendingDocRef.current = null
            const notes = JSON.stringify(editor.getJSON())
            writeNotes(notes)
              .then(() => onSavedRef.current?.(notes))
              .catch((e) => console.error('Falha ao salvar notas:', e))
          }, DEBOUNCE_MS)
        }
      },
      [kind, id]
    )

    const persist = useCallback(async (): Promise<void> => {
      if (!editor) return
      const notes = JSON.stringify(editor.getJSON())
      await writeNotes(notes)
      onSavedRef.current?.(notes)
    }, [editor, writeNotes])

    useImperativeHandle(
      ref,
      () => ({
        flushSave: async () => {
          if (debounceRef.current) clearTimeout(debounceRef.current)
          pendingDocRef.current = null
          if (readOnly) return
          await persist()
        }
      }),
      [persist, readOnly]
    )

    // Ao trocar de dono ou sair da tela, grava a edição pendente a partir do documento guardado:
    // a instância do editor já pode ter sido destruída e getJSON() falharia.
    useEffect(() => {
      return () => {
        if (debounceRef.current) clearTimeout(debounceRef.current)
        const doc = pendingDocRef.current
        pendingDocRef.current = null
        if (!doc) return
        const notes = JSON.stringify(doc.toJSON())
        writeNotes(notes)
          .then(() => onSavedRef.current?.(notes))
          .catch((e) => console.error('Falha ao salvar notas:', e))
      }
    }, [writeNotes])

    useEffect(() => {
      if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly, false)
    }, [editor, readOnly])

    if (readOnly) return <EditorContent editor={editor} />

    return (
      <div>
        <BubbleToolbar editor={editor} />
        <TableContextMenu editor={editor} />
        {editor && (
          <DragHandle editor={editor}>
            <div className="ct-tool" style={{ cursor: 'grab', padding: 2 }}>
              <GripVertical size={16} />
            </div>
          </DragHandle>
        )}
        <EditorContent editor={editor} />
      </div>
    )
  }
)
