import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ControlButton,
  Controls,
  EdgeLabelRenderer,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  type Connection as FlowConnection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChangeset,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Tooltip } from 'antd'
import { Check, Maximize, MousePointerClick, Repeat, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { WorkflowBranch, WorkflowGraph, WorkflowNode } from '@shared/types'
import type { Connection } from '@shared/workflowGraph'
import { useThemeSettings } from '@renderer/theme/themeSettings'
import { GRID, PALETTE_DRAG_TYPE, type Selection } from './workflowEditor'

export type Orientation = 'horizontal' | 'vertical'

export interface WfCanvasApi {
  center: () => { x: number; y: number }
  focus: (id: string) => void
}

const NODE_WIDTH = 232
const ICON = { size: 12, strokeWidth: 2, 'aria-hidden': true } as const

const ARIA_LABELS = {
  'controls.ariaLabel': 'Controles do canvas',
  'controls.zoomIn.ariaLabel': 'Aproximar',
  'controls.zoomOut.ariaLabel': 'Afastar',
  'controls.fitView.ariaLabel': 'Ajustar à tela',
  'controls.interactive.ariaLabel': 'Travar ou destravar a edição',
  'minimap.ariaLabel': 'Minimapa',
  'handle.ariaLabel': 'Alça de ligação'
}

interface CanvasContextValue {
  orientation: Orientation
  selectEdge: (id: string) => void
  renderNode: (node: WorkflowNode, selected: boolean, sides: HandleSides) => ReactNode
}

const CanvasContext = createContext<CanvasContextValue | null>(null)

function useCanvas(): CanvasContextValue {
  const ctx = useContext(CanvasContext)
  if (!ctx) throw new Error('WfCanvas ausente')
  return ctx
}

export interface HandleSides {
  target: Position
  source: Position
}

const SIDES: Record<Orientation, HandleSides> = {
  horizontal: { target: Position.Left, source: Position.Right },
  vertical: { target: Position.Top, source: Position.Bottom }
}

type FlowNode = Node<{ node: WorkflowNode }, 'wf'>
type FlowEdge = Edge<{ output?: WorkflowBranch; maxLoops?: number }, 'wf'>

function WfFlowNode({ data, selected }: NodeProps<FlowNode>): React.JSX.Element {
  const { renderNode, orientation } = useCanvas()
  return <>{renderNode(data.node, selected, SIDES[orientation])}</>
}

function loopPath(sx: number, sy: number, tx: number, ty: number): [string, number, number] {
  const dy = Math.max(sy, ty) + 170
  const c1 = sx + 140
  const c2 = tx - 140
  return [
    `M ${sx} ${sy} C ${c1} ${dy}, ${c2} ${dy}, ${tx} ${ty}`,
    (sx + 3 * c1 + 3 * c2 + tx) / 8,
    (sy + 6 * dy + ty) / 8
  ]
}

function WfFlowEdge(props: EdgeProps<FlowEdge>): React.JSX.Element {
  const { selectEdge } = useCanvas()
  const loop = props.data?.maxLoops !== undefined
  const [path, labelX, labelY] =
    loop && props.targetX < props.sourceX + 24
      ? loopPath(props.sourceX, props.sourceY, props.targetX, props.targetY)
      : getBezierPath(props)
  const output = props.data?.output
  const label = loop ? (
    <>
      <Repeat {...ICON} />
      até {props.data?.maxLoops}×
    </>
  ) : output ? (
    <>
      {output === 'sim' ? <Check {...ICON} /> : <X {...ICON} />}
      {output === 'sim' ? 'Sim' : 'Não'}
    </>
  ) : null
  return (
    <>
      <BaseEdge id={props.id} path={path} className={loop ? 'ct-wf-loop' : undefined} />
      {label && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`ct-wf-edge-label nodrag nopan${props.selected ? ' sel' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onClick={() => selectEdge(props.id)}
          >
            {label}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

const CONTROLS = [
  {
    key: 'in',
    icon: ZoomIn,
    tip: 'Aproximar (Ctrl + roda)',
    run: (f: ReactFlowInstance) => f.zoomIn()
  },
  { key: 'out', icon: ZoomOut, tip: 'Afastar', run: (f: ReactFlowInstance) => f.zoomOut() },
  {
    key: 'fit',
    icon: Maximize,
    tip: 'Ajustar à tela',
    run: (f: ReactFlowInstance) => f.fitView({ maxZoom: 1, padding: 0.15, duration: 200 })
  }
]

const NODE_TYPES = { wf: WfFlowNode }
const EDGE_TYPES = { wf: WfFlowEdge }

const toConnection = (c: FlowConnection | Edge): Connection => ({
  source: c.source,
  target: c.target,
  ...(c.sourceHandle ? { output: c.sourceHandle as WorkflowBranch } : {})
})

export interface WfCanvasProps {
  graph: WorkflowGraph
  renderNode: (node: WorkflowNode, selected: boolean, sides: HandleSides) => ReactNode
  selection: Selection
  onSelect: (selection: Selection) => void
  label: string
  readOnly?: boolean
  orientation?: Orientation
  onGraph?: (graph: WorkflowGraph) => void
  onConnect?: (connection: Connection) => void
  isValidConnection?: (connection: Connection) => boolean
  onDropItem?: (data: string, at: { x: number; y: number }, nodeId: string | null) => void
  apiRef?: RefObject<WfCanvasApi | null>
  emptyHint?: string
}

export function WfCanvas(props: WfCanvasProps): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  )
}

function CanvasInner({
  graph,
  renderNode,
  selection,
  onSelect,
  label,
  readOnly = false,
  orientation = 'horizontal',
  onGraph,
  onConnect,
  isValidConnection,
  onDropItem,
  apiRef,
  emptyHint
}: WfCanvasProps): React.JSX.Element {
  const { mode } = useThemeSettings()
  const flow = useReactFlow()
  const wrapper = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = wrapper.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const [sizes, setSizes] = useState(new Map<string, { width: number; height: number }>())

  if (apiRef) {
    apiRef.current = {
      center: () => {
        const r = wrapper.current?.getBoundingClientRect()
        const p = flow.screenToFlowPosition({
          x: r ? r.left + r.width / 2 : 0,
          y: r ? r.top + r.height / 2 : 0
        })
        return { x: p.x - NODE_WIDTH / 2, y: p.y - 40 }
      },
      focus: (id) => {
        const n = graph.nodes.find((node) => node.id === id)
        if (n)
          void flow.setCenter(n.position.x + NODE_WIDTH / 2, n.position.y + 60, {
            zoom: flow.getZoom(),
            duration: 200
          })
      }
    }
  }

  const nodes = useMemo<FlowNode[]>(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: 'wf',
        position: n.position,
        data: { node: n },
        measured: sizes.get(n.id),
        selected: selection?.kind === 'node' && selection.id === n.id,
        deletable: false
      })),
    [graph.nodes, selection, sizes]
  )

  const edges = useMemo<FlowEdge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: 'wf',
        source: e.source,
        target: e.target,
        sourceHandle: e.output ?? null,
        data: { output: e.output, maxLoops: e.max_loops },
        selected: selection?.kind === 'edge' && selection.id === e.id,
        deletable: false
      })),
    [graph.edges, selection]
  )

  const onNodesChange = useCallback(
    (changeset: NodeChangeset<FlowNode>) => {
      const changes = changeset.toArray()
      const resized = changes.flatMap((c) =>
        c.type === 'dimensions' && c.dimensions ? [[c.id, c.dimensions] as const] : []
      )
      if (resized.length > 0) setSizes((prev) => new Map([...prev, ...resized]))
      const moved = new Map<string, { x: number; y: number }>()
      for (const c of changes) {
        if (c.type === 'position' && c.position) moved.set(c.id, c.position)
      }
      if (moved.size > 0 && onGraph)
        onGraph({
          ...graph,
          nodes: graph.nodes.map((n) => {
            const p = moved.get(n.id)
            return p ? { ...n, position: p } : n
          })
        })
    },
    [graph, onGraph]
  )

  const ctx = useMemo<CanvasContextValue>(
    () => ({
      orientation,
      renderNode,
      selectEdge: (id) => onSelect({ kind: 'edge', id })
    }),
    [orientation, renderNode, onSelect]
  )

  const onDrop = (e: React.DragEvent): void => {
    const data = e.dataTransfer.getData(PALETTE_DRAG_TYPE)
    if (!data || readOnly || !onDropItem) return
    e.preventDefault()
    const target = (e.target as HTMLElement).closest('.react-flow__node')
    onDropItem(
      data,
      flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
      target?.getAttribute('data-id') ?? null
    )
  }

  return (
    <CanvasContext.Provider value={ctx}>
      <div
        ref={wrapper}
        className="ct-wf-canvas"
        role="application"
        aria-label={label}
        onDragOver={(e) => {
          if (!readOnly && e.dataTransfer.types.includes(PALETTE_DRAG_TYPE)) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
          }
        }}
        onDrop={onDrop}
      >
        <ReactFlow<FlowNode, FlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodesChange={onNodesChange}
          onNodeClick={(_, n) => onSelect({ kind: 'node', id: n.id })}
          onNodeDragStart={(_, n) => onSelect({ kind: 'node', id: n.id })}
          onEdgeClick={(_, e) => onSelect({ kind: 'edge', id: e.id })}
          onPaneClick={() => onSelect(null)}
          onConnect={(c) => onConnect?.(toConnection(c))}
          onConnectEnd={(_, state) => {
            if (state.isValid === false && state.fromNode && state.toNode)
              onConnect?.({
                source: state.fromNode.id,
                target: state.toNode.id,
                ...(state.fromHandle?.id ? { output: state.fromHandle.id as WorkflowBranch } : {})
              })
          }}
          isValidConnection={(c) => isValidConnection?.(toConnection(c)) ?? false}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly && !!onConnect}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          snapToGrid
          snapGrid={[GRID, GRID]}
          minZoom={0.4}
          maxZoom={1.6}
          fitView
          fitViewOptions={{ maxZoom: 1, padding: 0.15 }}
          forceColorMode={mode}
          ariaLabelConfig={ARIA_LABELS}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={GRID} size={1} />
          <Controls
            position="bottom-left"
            showZoom={false}
            showFitView={false}
            showInteractive={false}
          >
            {CONTROLS.map(({ key, icon: Icon, tip, run }) => (
              <Tooltip key={key} title={tip} placement="right">
                <ControlButton aria-label={tip} onClick={() => run(flow)}>
                  <Icon size={14} strokeWidth={1.75} aria-hidden />
                </ControlButton>
              </Tooltip>
            ))}
          </Controls>
          {width > 560 && (
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              style={{ width: 168, height: 104 }}
            />
          )}
        </ReactFlow>
        {!readOnly && emptyHint && graph.nodes.length <= 1 && (
          <div className="ct-wf-empty">
            <MousePointerClick size={16} strokeWidth={1.75} aria-hidden />
            {emptyHint}
          </div>
        )}
        {!readOnly && (
          <div className="ct-wf-tip">Arraste o fundo para mover · roda do mouse para zoom</div>
        )}
      </div>
    </CanvasContext.Provider>
  )
}
