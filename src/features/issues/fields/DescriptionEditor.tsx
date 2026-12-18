import { useEffect, useRef, useState } from 'react'
import {
  HtmlEditor,
  Inject,
  Link,
  PasteCleanup,
  QuickToolbar,
  RichTextEditorComponent,
  Toolbar,
} from '@syncfusion/ej2-react-richtexteditor'
import '@syncfusion/ej2-material3-theme/styles/rich-text-editor/index.css'
import './fields.scss'

export interface DescriptionEditorProps {
  id: string
  /** The starting HTML. Later changes to this prop are ignored: remount (change `key`) to reset. */
  value: string
  onChange: (html: string) => void
  autoFocus?: boolean
}

const TOOLBAR = [
  'Bold', 'Italic', 'Underline', 'StrikeThrough', '|',
  'Formats', 'OrderedList', 'UnorderedList', 'Blockquote', 'InsertCode', '|',
  'CreateLink', 'ClearFormat', '|',
  'Undo', 'Redo',
]

const FORMAT_TYPES = [
  { text: 'Paragraph', value: 'P' },
  { text: 'Heading 2', value: 'H2' },
  { text: 'Heading 3', value: 'H3' },
  { text: 'Code', value: 'Pre' },
]

/** The rich-text description editor (loaded lazily: it is large). It produces HTML. */
export default function DescriptionEditor({ id, value, onChange, autoFocus }: DescriptionEditorProps) {
  const editorRef = useRef<RichTextEditorComponent>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [initial] = useState(value)
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })

  function report() {
    const html = editorRef.current?.getHtml()
    if (html !== undefined) onChangeRef.current(html)
  }

  return (
    // `input` events bubble from the editable area, so the form always sees the latest HTML
    // (the editor's own `change` event only fires on blur).
    <div ref={rootRef} className="issue-field issue-field--editor" onInput={report}>
      <RichTextEditorComponent
        ref={editorRef}
        id={id}
        cssClass="issue-field"
        value={initial}
        height={200}
        toolbarSettings={{ items: TOOLBAR }}
        format={{ types: FORMAT_TYPES }}
        placeholder="Add a description"
        enableTabKey={false}
        change={report}
        actionComplete={report}
        created={() => {
          const area = rootRef.current?.querySelector<HTMLElement>('[contenteditable="true"]')
          area?.setAttribute('aria-label', 'Description')
          if (autoFocus) editorRef.current?.focusIn()
        }}
      >
        <Inject services={[Toolbar, HtmlEditor, Link, QuickToolbar, PasteCleanup]} />
      </RichTextEditorComponent>
    </div>
  )
}
