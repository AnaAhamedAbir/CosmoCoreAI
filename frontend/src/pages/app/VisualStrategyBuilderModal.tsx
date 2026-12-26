import React, { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import ReactFlow, {
    ReactFlowProvider,
    addEdge,
    useNodesState,
    useEdgesState,
    Controls,
    Background,
    Handle,
    Position,
    Connection,
    Node,
    Panel,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { Hammer, Trash2, Zap, Activity, AlertTriangle, Plus } from 'lucide-react';
import Button from '@/components/common/Button';
import client from '@/services/client';
import { useToast } from '@/context/ToastContext';

// --- Custom Nodes ---

const TriggerNode = ({ id, data, isConnectable }: any) => {
    return (
        <div className="bg-[#050505] border-2 border-blue-500 rounded-xl p-4 shadow-[0_0_20px_rgba(59,130,246,0.3)] min-w-[240px]">
            <div className="flex items-center justify-between gap-2 mb-3 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                    <Activity size={16} className="text-blue-400" />
                    <span className="text-xs font-bold uppercase tracking-widest text-blue-400">Trigger</span>
                </div>
                <button
                    type="button"
                    onClick={() => data.onDelete?.(id)}
                    className="text-gray-500 hover:text-rose-400 transition-colors p-0.5"
                    title="Delete node"
                >
                    <Trash2 size={13} />
                </button>
            </div>

            <div className="space-y-3">
                <div>
                    <label className="text-[10px] text-gray-500 uppercase block mb-1">Indicator</label>
                    <select
                        className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-xs text-white focus:border-blue-500 outline-none"
                        onChange={(evt) => data.onChange?.('indicator', evt.target.value)}
                        value={data.indicator || 'RSI'}
                    >
                        <option value="RSI">RSI</option>
                        <option value="MACD">MACD</option>
                        <option value="SMA">SMA</option>
                        <option value="EMA">EMA</option>
                        <option value="Bollinger">Bollinger Bands</option>
                    </select>
                </div>

                <div className="flex gap-2">
                    <div className="w-1/3">
                        <label className="text-[10px] text-gray-500 uppercase block mb-1">Op</label>
                        <select
                            className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-xs text-white focus:border-blue-500 outline-none"
                            onChange={(evt) => data.onChange?.('operator', evt.target.value)}
                            value={data.operator || '<'}
                        >
                            <option value="<">&lt;</option>
                            <option value=">">&gt;</option>
                            <option value="=">=</option>
                            <option value="crosses_above">Cross Up</option>
                            <option value="crosses_below">Cross Down</option>
                        </select>
                    </div>
                    <div className="flex-1">
                        <label className="text-[10px] text-gray-500 uppercase block mb-1">Value</label>
                        <input
                            type="number"
                            className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-xs text-white focus:border-blue-500 outline-none"
                            placeholder="30"
                            onChange={(evt) => data.onChange?.('value', evt.target.value === '' ? '' : Number(evt.target.value))}
                            value={data.value ?? 30}
                        />
                    </div>
                </div>
            </div>

            <Handle type="source" position={Position.Right} isConnectable={isConnectable} className="!bg-blue-500 !w-3 !h-3" />
        </div>
    );
};

const ActionNode = ({ id, data, isConnectable }: any) => {
    return (
        <div className="bg-[#050505] border-2 border-pink-500 rounded-xl p-4 shadow-[0_0_20px_rgba(236,72,153,0.3)] min-w-[240px]">
            <Handle type="target" position={Position.Left} isConnectable={isConnectable} className="!bg-pink-500 !w-3 !h-3" />

            <div className="flex items-center justify-between gap-2 mb-3 border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                    <Zap size={16} className="text-pink-400" />
                    <span className="text-xs font-bold uppercase tracking-widest text-pink-400">Action</span>
                </div>
                <button
                    type="button"
                    onClick={() => data.onDelete?.(id)}
                    className="text-gray-500 hover:text-rose-400 transition-colors p-0.5"
                    title="Delete node"
                >
                    <Trash2 size={13} />
                </button>
            </div>

            <div className="space-y-3">
                <div>
                    <label className="text-[10px] text-gray-500 uppercase block mb-1">Execute</label>
                    <select
                        className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-xs text-white focus:border-pink-500 outline-none"
                        onChange={(evt) => data.onChange?.('action', evt.target.value)}
                        value={data.action || 'BUY'}
                    >
                        <option value="BUY">Long / Buy</option>
                        <option value="SELL">Short / Sell</option>
                        <option value="CLOSE">Close Position</option>
                    </select>
                </div>

                <div>
                    <label className="text-[10px] text-gray-500 uppercase block mb-1">Amount (% Balance)</label>
                    <input
                        type="number"
                        className="w-full bg-black/40 border border-white/10 rounded px-2 py-1 text-xs text-white focus:border-pink-500 outline-none"
                        placeholder="100"
                        max="100"
                        min="1"
                        onChange={(evt) => data.onChange?.('amount', evt.target.value === '' ? '' : Number(evt.target.value))}
                        value={data.amount ?? 100}
                    />
                </div>
            </div>
        </div>
    );
};

const nodeTypes = {
    trigger: TriggerNode,
    action: ActionNode,
};

interface VisualStrategyBuilderModalProps {
    onClose: () => void;
    onSave: (name: string, config: any) => void;
}

const VisualStrategyBuilderModal: React.FC<VisualStrategyBuilderModalProps> = ({ onClose, onSave }) => {
    const { showToast } = useToast();
    const reactFlowWrapper = useRef<HTMLDivElement>(null);
    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const [reactFlowInstance, setReactFlowInstance] = useState<any>(null);
    const [name, setName] = useState('');
    const [isCompiling, setIsCompiling] = useState(false);

    useEffect(() => {
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isCompiling) onClose();
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [onClose, isCompiling]);

    const onConnect = useCallback(
        (params: Connection) =>
            setEdges((eds) => addEdge({ ...params, animated: true, style: { stroke: '#fff', strokeWidth: 2 } }, eds)),
        [setEdges]
    );

    const updateNodeData = useCallback(
        (nodeId: string, field: string, value: any) => {
            setNodes((nds) =>
                nds.map((node) =>
                    node.id === nodeId
                        ? { ...node, data: { ...node.data, [field]: value } }
                        : node
                )
            );
        },
        [setNodes]
    );

    const deleteNode = useCallback(
        (nodeId: string) => {
            setNodes((nds) => nds.filter((n) => n.id !== nodeId));
            setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
        },
        [setNodes, setEdges]
    );

    const addModuleNode = useCallback(
        (type: 'trigger' | 'action', position?: { x: number; y: number }) => {
            const id = `${type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
            const pos = position || {
                x: type === 'trigger' ? 80 : 420,
                y: 80 + nodes.length * 40,
            };
            const newNode: Node = {
                id,
                type,
                position: pos,
                data: {
                    label: `${type} node`,
                    indicator: 'RSI',
                    operator: '<',
                    value: 30,
                    action: 'BUY',
                    amount: 100,
                    onChange: (field: string, val: any) => updateNodeData(id, field, val),
                    onDelete: (nid: string) => deleteNode(nid),
                },
            };
            setNodes((nds) => nds.concat(newNode));
        },
        [nodes.length, setNodes, updateNodeData, deleteNode]
    );

    const onDragOver = useCallback((event: React.DragEvent) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    }, []);

    const onDrop = useCallback(
        (event: React.DragEvent) => {
            event.preventDefault();
            const type = event.dataTransfer.getData('application/reactflow') as 'trigger' | 'action';
            if ((type !== 'trigger' && type !== 'action') || !reactFlowInstance) return;

            const position = reactFlowInstance.screenToFlowPosition({
                x: event.clientX,
                y: event.clientY,
            });
            addModuleNode(type, position);
        },
        [reactFlowInstance, addModuleNode]
    );

    const handleCompile = async () => {
        const trimmedName = name.trim();
        if (!trimmedName) {
            showToast('Please enter a strategy name.', 'error');
            return;
        }

        const triggerNodes = nodes.filter((n) => n.type === 'trigger');
        const actionNodes = nodes.filter((n) => n.type === 'action');

        if (triggerNodes.length === 0 || actionNodes.length === 0) {
            showToast('Strategy must have at least one Trigger node and one Action node.', 'error');
            return;
        }

        const validEdges = edges.filter((e) => {
            const src = nodes.find((n) => n.id === e.source);
            const tgt = nodes.find((n) => n.id === e.target);
            return src?.type === 'trigger' && tgt?.type === 'action';
        });

        if (validEdges.length === 0) {
            showToast('Connect at least one Trigger output to an Action input.', 'error');
            return;
        }

        // Build backend-compatible VisualStrategyConfig ({ nodes, edges })
        const visualConfig = {
            nodes: nodes.map((n) => {
                if (n.type === 'trigger') {
                    const indicator = n.data?.indicator || 'RSI';
                    const rawOp = n.data?.operator || '<';
                    const operator =
                        rawOp === 'crossing_up'
                            ? 'crosses_above'
                            : rawOp === 'crossing_down'
                                ? 'crosses_below'
                                : rawOp;
                    const value = Number.isFinite(Number(n.data?.value)) ? Number(n.data?.value) : 30;
                    return {
                        id: n.id,
                        type: 'TRIGGER',
                        position: { x: Number(n.position?.x || 0), y: Number(n.position?.y || 0) },
                        data: {
                            label: `${indicator} ${operator} ${value}`,
                            indicator,
                            operator,
                            value,
                            params: { indicator, operator, value },
                        },
                    };
                }
                const action = n.data?.action || 'BUY';
                const amount = Number.isFinite(Number(n.data?.amount)) ? Number(n.data?.amount) : 100;
                return {
                    id: n.id,
                    type: 'ACTION',
                    position: { x: Number(n.position?.x || 0), y: Number(n.position?.y || 0) },
                    data: {
                        label: `${action} (${amount}%)`,
                        action,
                        amount,
                        params: { action, amount },
                    },
                };
            }),
            edges: validEdges.map((e) => ({
                id: e.id || `${e.source}-${e.target}`,
                source: e.source,
                target: e.target,
                sourceHandle: e.sourceHandle ?? null,
                targetHandle: e.targetHandle ?? null,
            })),
        };

        setIsCompiling(true);
        try {
            const validateRes = await client.post('/strategies/visual/validate', visualConfig);
            if (!validateRes.data?.valid) {
                showToast(validateRes.data?.message || 'Strategy validation failed.', 'error');
                return;
            }

            const saveRes = await client.post('/strategies/visual/save', visualConfig, {
                params: { name: trimmedName },
            });

            const savedStrategyName = saveRes.data?.filename || trimmedName;
            showToast(`Strategy "${savedStrategyName}" compiled & saved!`, 'success');
            onSave(savedStrategyName, visualConfig);
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Failed to compile or save visual strategy.';
            showToast(String(detail), 'error');
        } finally {
            setIsCompiling(false);
        }
    };

    return createPortal(
        <div className="fixed inset-0 bg-black/90 backdrop-blur-xl z-[99990] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-300">
            <div className="bg-[#050505] border border-white/10 w-full h-full max-w-7xl rounded-2xl shadow-2xl flex flex-col overflow-hidden">
                {/* Header */}
                <div className="min-h-16 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-2.5 bg-black/40">
                    <div className="flex items-center gap-2.5 sm:gap-4">
                        <div className="bg-violet-500/20 p-2 rounded-lg text-violet-400 shrink-0">
                            <Hammer size={18} />
                        </div>
                        <div>
                            <h2 className="text-base sm:text-xl font-bold text-white tracking-wide">Visual Logic Architect</h2>
                            <p className="text-[10px] text-gray-500 font-mono">REACTFLOW ENGINE v11.0</p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-4 w-full sm:w-auto">
                        <input
                            type="text"
                            placeholder="Strategy Name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 sm:px-4 sm:py-2 text-white text-xs sm:text-sm focus:border-violet-500 outline-none flex-1 sm:flex-none sm:w-64 min-w-[120px]"
                        />
                        <Button variant="secondary" onClick={onClose} disabled={isCompiling} className="border-white/10 hover:bg-white/10 text-gray-400 hover:text-white">
                            Cancel
                        </Button>
                        <Button onClick={handleCompile} disabled={isCompiling} className="bg-violet-600 hover:bg-violet-500 text-white border-0 flex items-center gap-2">
                            {isCompiling ? <Activity className="animate-spin" size={16} /> : <Zap size={16} />}
                            {isCompiling ? 'Compiling...' : 'Compile & Deploy'}
                        </Button>
                    </div>
                </div>

                <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
                    {/* Sidebar (Stacks cleanly on mobile with click-to-add support) */}
                    <div className="w-full md:w-64 bg-black/20 border-b md:border-b-0 md:border-r border-white/5 p-3 md:p-4 flex flex-col gap-4 md:gap-6 overflow-y-auto z-10 shrink-0">
                        <div>
                            <h3 className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">Logic Modules</h3>
                            <p className="text-xs text-gray-500 mb-3">Drag onto canvas or tap + to add.</p>

                            <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5 md:space-y-3 md:block">
                                <div
                                    className="bg-[#0A0A0A] border-2 border-blue-500/50 p-3 rounded-lg cursor-grab hover:border-blue-500 hover:bg-blue-500/10 transition-colors flex items-center justify-between gap-2"
                                    onDragStart={(event) => event.dataTransfer.setData('application/reactflow', 'trigger')}
                                    onClick={() => addModuleNode('trigger')}
                                    draggable
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="bg-blue-500/20 p-2 rounded text-blue-400 shrink-0"><Activity size={16} /></div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-gray-200 truncate">Trigger</p>
                                            <p className="text-[10px] text-gray-500 truncate">Signal Condition</p>
                                        </div>
                                    </div>
                                    <Plus size={14} className="text-blue-400 shrink-0" />
                                </div>

                                <div
                                    className="bg-[#0A0A0A] border-2 border-pink-500/50 p-3 rounded-lg cursor-grab hover:border-pink-500 hover:bg-pink-500/10 transition-colors flex items-center justify-between gap-2"
                                    onDragStart={(event) => event.dataTransfer.setData('application/reactflow', 'action')}
                                    onClick={() => addModuleNode('action')}
                                    draggable
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="bg-pink-500/20 p-2 rounded text-pink-400 shrink-0"><Zap size={16} /></div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-gray-200 truncate">Action</p>
                                            <p className="text-[10px] text-gray-500 truncate">Execute Order</p>
                                        </div>
                                    </div>
                                    <Plus size={14} className="text-pink-400 shrink-0" />
                                </div>
                            </div>
                        </div>

                        <div className="hidden md:block mt-auto bg-blue-900/10 border border-blue-500/20 p-4 rounded-xl">
                            <div className="flex items-start gap-2">
                                <AlertTriangle size={16} className="text-blue-400 shrink-0 mt-0.5" />
                                <p className="text-xs text-blue-200/70 leading-relaxed">
                                    Tip: Connect a <b>Trigger</b> output to an <b>Action</b> input. Select an edge and press Backspace/Delete to remove it.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Canvas */}
                    <div className="flex-1 bg-[#050510] relative h-full min-h-[300px]" ref={reactFlowWrapper}>
                        <ReactFlow
                            nodes={nodes}
                            edges={edges}
                            onNodesChange={onNodesChange}
                            onEdgesChange={onEdgesChange}
                            onConnect={onConnect}
                            onInit={setReactFlowInstance}
                            onDrop={onDrop}
                            onDragOver={onDragOver}
                            nodeTypes={nodeTypes}
                            deleteKeyCode={['Backspace', 'Delete']}
                            fitView
                        >
                            <Background color="#334155" gap={20} size={1} />
                            <Controls className="bg-[#0A0A0A] border border-white/10 text-white fill-white" />
                            <Panel position="bottom-center" className="bg-black/60 backdrop-blur px-4 py-2 rounded-full border border-white/10 text-xs text-gray-400 mb-6">
                                {nodes.length} Modules Active • {edges.length} Connections
                            </Panel>
                        </ReactFlow>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default function VisualStrategyBuilderWrapper(props: VisualStrategyBuilderModalProps) {
    return (
        <ReactFlowProvider>
            <VisualStrategyBuilderModal {...props} />
        </ReactFlowProvider>
    );
}
