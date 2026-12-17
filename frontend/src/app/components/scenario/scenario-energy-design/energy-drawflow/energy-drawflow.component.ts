import { CommonModule } from '@angular/common';
import {
    ChangeDetectorRef,
    Component,
    EventEmitter,
    inject,
    Output,
    Renderer2,
    ViewChild,
} from '@angular/core';
import Drawflow, { DrawflowNode } from 'drawflow';
import { AlertService } from '../../../../shared/services/alert.service';
import { ToastService } from '../../../../shared/services/toast.service';
import {
    ScenarioBaseInfoModel,
    ScenarioUpdatedModel,
    ScenarioUpdatedModel_project,
    ScenarioUpdatedModel_scenario,
} from '../../models/scenario.model';
import {
    ScenarioStateModel,
    ScenarioStateService,
} from '../../services/scenario-state.service';
import { ScenarioService } from '../../services/scenario.service';
import { FormComponent } from '../form/form.component';
import { ModalComponent } from '../modal/modal.component';
import { ModalStateService } from '../modals/modal-state.service';
import {
    ConnectionInfo,
    EditFormModalInfo,
    FormModalInfo,
} from '../models/scenario-energy-design.model';

interface ContextMenuState {
    show: boolean;
    x: number;
    y: number;
    direction: 'left' | 'right';
    nodeId: number;
    nodeType: string;
    nodePorts: any;
    nodeConnections: {
        in: any[];
        out: any[];
    };
    nodeFlowsColor: string;
    showColorPicker: boolean;
}

@Component({
    selector: 'app-energy-drawflow',
    imports: [CommonModule],
    templateUrl: './energy-drawflow.component.html',
    styleUrl: './energy-drawflow.component.scss',
})
export class EnergyDrawflowComponent {
    editor!: Drawflow;
    flowZoom: number = 1;
    private originalPortPositions = new WeakMap<
        HTMLElement,
        { x: number; y: number; }
    >();
    private connectionRedrawScheduled = false;
    private removeConnectionHighlightMouseupListener?: () => void;
    private removeConnectionHighlightMousemoveListener?: () => void;

    formData!: any;
    formError: any = {
        msg: '',
        isShow: false,
    };
    seelctedConnection: any = { title: '' };
    ASSET_TYPE_NAME: string = 'asset_type_name';

    selected_nodeId: any;
    selected_flowId: any;
    touchTimer: any;

    contextmenu: ContextMenuState | null = null;
    toolBar: {
        isOpen: boolean;
        isPinnedOpen: boolean;
    } = {
            isOpen: false,
            isPinnedOpen: false,
        };
    canMoveDrawflow: boolean = false;
    isDragging: boolean = false;

    // hisotry management
    hasMoreUndo: boolean = false;
    hasMoreRedo: boolean = false;

    @ViewChild(FormComponent) formComponent!: FormComponent;
    @ViewChild(ModalComponent)
    modalComponent: ModalComponent = {} as ModalComponent;

    @Output('_drop') drop: EventEmitter<any> = new EventEmitter();
    @Output() toggleFullScreen: EventEmitter<any> = new EventEmitter();
    @Output('touchEnd') _touchEnd: EventEmitter<any> = new EventEmitter();
    @Output() startSimulation: EventEmitter<void> = new EventEmitter<void>();
    @Output() updateScenario: EventEmitter<ScenarioUpdatedModel> =
        new EventEmitter<ScenarioUpdatedModel>();

    private scenarioService = inject(ScenarioService);
    private renderer = inject(Renderer2);
    private alertService = inject(AlertService);
    private toastService = inject(ToastService);
    private cdr = inject(ChangeDetectorRef);
    private modalStateService = inject(ModalStateService);
    scenarioStateService = inject(ScenarioStateService);

    drawflowMovementState$ = this.scenarioStateService.drawflowMovementState;

    ngAfterViewInit() {
        setTimeout(() => {
            this.initDrawingBoard();
        }, 10);
    }

    private initDrawingBoard() {
        this.initDrawFlow();
        this.addEditorEvents();
        this.loadCurrentDrawflow();
    }

    private initDrawFlow() {
        if (typeof document !== 'undefined') {
            const drawFlowHtmlElement = document.getElementById('drawflow');
            this.editor = new Drawflowoverride(
                drawFlowHtmlElement as HTMLElement,
            );

            const container: HTMLElement | null =
                document.getElementById('drawflow');

            if (container) {
                this.DoubleClickOnNode(container);
            }

            this.editor.reroute = false;
            this.editor.curvature = 1;
            this.editor.force_first_input = true;
            this.editor.zoom = this.flowZoom;

            this.editor.start();
            this.editor.zoom_refresh();
        }
    }

    private addEditorEvents() {
        this.editor.on('import', (data: any) => {
            setTimeout(() => {
                this.updateInputPorts();
                this.updateNodeOrientations();
            }, 0);
        });

        this.editor.on('moduleChanged', () => {
            setTimeout(() => this.updateInputPorts(), 0);
        });

        this.editor.on('nodeCreated', (data: any) => {
            console.log('Drawflow event: nodeCreated');
            this.toastService.info('Drawflow event: nodeCreated');

            setTimeout(() => this.updateInputPorts(), 0);

            const d: {
                [nodeKey: string]: DrawflowNode;
            } = this.editor.export().drawflow.Home.data;
            const historyResult:
                | {
                    hasUndo: boolean;
                    hasRedo: boolean;
                }
                | undefined = this.scenarioService.recordDrawflowHistory(d);
            if (historyResult) {
                this.hasMoreUndo = historyResult.hasUndo;
                this.hasMoreRedo = historyResult.hasRedo;
            }

            if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
                this.onUpdateDrawflow();
        });

        this.editor.on('nodeDataChanged', (data: any) => {
            console.log('Drawflow event: nodeDataChanged');
        });

        this.editor.on('nodeRemoved', (data: any) => {
            console.log('Drawflow event: nodeRemoved');
            this.toastService.info('Drawflow event: nodeRemoved');

            const d: {
                [nodeKey: string]: DrawflowNode;
            } = this.editor.export().drawflow.Home.data;
            const historyResult:
                | {
                    hasUndo: boolean;
                    hasRedo: boolean;
                }
                | undefined = this.scenarioService.recordDrawflowHistory(d);
            if (historyResult) {
                this.hasMoreUndo = historyResult.hasUndo;
                this.hasMoreRedo = historyResult.hasRedo;
            }

            if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
                this.onUpdateDrawflow();
        });

        this.editor.on('connectionCreated', (connection: any) => {
            console.log('Drawflow event: connectionCreated');
            this.toastService.info('Drawflow event: connectionCreated');
            this.editor.connection_ele?.classList.remove(
                'connection-preview',
            );

            connection = {
                input_node: connection.input_id,
                input_port: connection.input_class,
                output_node: connection.output_id,
                output_port: connection.output_class,
            };
            this.connectionCreated(connection);
            this.updateInputPorts();
            this.scheduleConnectionRedraw();
        });

        this.editor.on('connectionRemoved', (connection: any) => {
            console.log('Drawflow event: connectionRemoved');
            this.toastService.info('Drawflow event: connectionRemoved');

            setTimeout(() => this.updateInputPorts(), 0);
            const d: {
                [nodeKey: string]: DrawflowNode;
            } = this.editor.export().drawflow.Home.data;
            const historyResult:
                | {
                    hasUndo: boolean;
                    hasRedo: boolean;
                }
                | undefined = this.scenarioService.recordDrawflowHistory(d);
            if (historyResult) {
                this.hasMoreUndo = historyResult.hasUndo;
                this.hasMoreRedo = historyResult.hasRedo;
            }
        });

        this.editor.on('connectionSelected', (connection: any) => { });

        this.editor.on('zoom', (data: any) => { });

        this.editor.on('contextmenu', (e: any) => {
            this.unShowConextMenu();

            e.preventDefault;
            e.stopPropagation;

            const closestNode = e.target.closest('.drawflow-node');
            const closestEdge = e.target.closest('.main-path');

            if (closestNode) {
                this.showConextMenu(
                    e.clientX,
                    e.clientY,
                    closestNode
                        ? closestNode.id.split('node-')[1]
                        : closestEdge.id.split('node-')[1],
                );
            }
        });

        this.editor.on('nodeMoved', (nodeId: any) => {
            this.saveCurrentDrawflow(undefined);
            this.scheduleConnectionRedraw();

            const d: {
                [nodeKey: string]: DrawflowNode;
            } = this.editor.export().drawflow.Home.data;
            const historyResult:
                | {
                    hasUndo: boolean;
                    hasRedo: boolean;
                }
                | undefined = this.scenarioService.recordDrawflowHistory(d);
            if (historyResult) {
                this.hasMoreUndo = historyResult.hasUndo;
                this.hasMoreRedo = historyResult.hasRedo;
            }
        });

        this.editor.on('translate', (position: any) => { });

        this.editor.on('mouseMove', () => {
            if (this.editor.drag) this.scheduleConnectionRedraw();
        });

        this.renderer.listen('window', 'click', (e: any) => {
            if (
                e.target &&
                // !this.contextMenuRef.nativeElement.contains(e.target)
                !e.target.closest('#contextmenu') &&
                this.contextmenu
            ) {
                this.unShowConextMenu();
            }
        });

        this.connectionMagneticSnap();
        this.setupConnectionHighlighting();

        this.manageDrawflowMovementPossibility();
    }

    private setupConnectionHighlighting() {
        this.editor.container.addEventListener(
            'mousedown',
            (event: MouseEvent) => {
                const target = event.target as HTMLElement;
                const port = target.closest<HTMLElement>('.input, .output');

                if (port) {
                    if (port.classList.contains('input')) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        this.clearConnectionHighlighting();
                        return;
                    }

                    if (port.classList.contains('fixed')) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        this.clearConnectionHighlighting();
                        return;
                    }

                    this.highlightPossibleConnections(port);
                } else {
                    this.clearConnectionHighlighting();
                }
            },
            true,
        );

        this.editor.container.addEventListener(
            'touchstart',
            (event: TouchEvent) => {
                const target = event.target as HTMLElement;

                if (target.closest('.input')) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    this.clearConnectionHighlighting();
                }
            },
            true,
        );

        this.removeConnectionHighlightMousemoveListener = this.renderer.listen(
            'window',
            'mousemove',
            () => this.markActiveConnectionPreview(),
        );
        this.removeConnectionHighlightMouseupListener = this.renderer.listen(
            'window',
            'mouseup',
            () => this.clearConnectionHighlighting(),
        );
    }

    private markActiveConnectionPreview() {
        if (this.editor.connection && this.editor.connection_ele) {
            this.editor.connection_ele.classList.add('connection-preview');
        }
    }

    private highlightPossibleConnections(startPort: HTMLElement) {
        this.clearConnectionHighlighting();

        const startNodeElement = startPort.closest<HTMLElement>('.drawflow-node');
        const startNodeId = Number(startNodeElement?.id.split('node-')[1]);
        const startNode = this.getNodeById(startNodeId);
        const startSide = startPort.classList.contains('input')
            ? 'input'
            : 'output';

        if (!startNodeElement || !startNode) return;

        const startPortName = Object.keys(
            startSide === 'input' ? startNode.inputs : startNode.outputs,
        ).find((name) => startPort.classList.contains(name));

        if (!startPortName) return;

        this.editor.container.classList.add('connection-mode');
        startNodeElement.classList.add('connection-origin');
        startPort.classList.add('connection-source-port');

        if (!this.isPortAvailable(startNode, startSide, startPortName)) return;

        const targetSide = startSide === 'input' ? 'output' : 'input';
        const nodes = this.editor.drawflow.drawflow[this.editor.module].data;

        Object.values(nodes).forEach((node) => {
            if (
                node.id === startNode.id ||
                !this.isConnectionThroughBus(startNode, node)
            ) {
                return;
            }

            const ports = targetSide === 'input' ? node.inputs : node.outputs;
            const nodeElement = document.getElementById(`node-${node.id}`);

            if (!nodeElement) return;

            Object.keys(ports).forEach((portName) => {
                if (!this.isPortAvailable(node, targetSide, portName)) return;

                const portElement = Array.from(
                    nodeElement.querySelectorAll<HTMLElement>(
                        targetSide === 'input' ? '.input' : '.output',
                    ),
                ).find((port) => port.classList.contains(portName));

                if (portElement) {
                    nodeElement.classList.add('connection-possible');
                    portElement.classList.add('connection-port-possible');
                }
            });
        });
    }

    private isPortAvailable(
        node: DrawflowNode,
        side: 'input' | 'output',
        portName: string,
    ) {
        if (node.data.type === 'bus') return true;

        const ports = side === 'input' ? node.inputs : node.outputs;
        return ports[portName]?.connections.length === 0;
    }

    private clearConnectionHighlighting() {
        this.editor.container.classList.remove('connection-mode');
        this.editor.container
            .querySelectorAll(
                '.connection-origin, .connection-possible, .connection-source-port, .connection-port-possible',
            )
            .forEach((element) => {
                element.classList.remove(
                    'connection-origin',
                    'connection-possible',
                    'connection-source-port',
                    'connection-port-possible',
                );
            });
    }

    private loadCurrentDrawflow() {
        const currentScenarioData: ScenarioStateModel | null =
            this.scenarioStateService.getScenarioData();

        if (currentScenarioData) {
            let CURRENT_DRAWFLOW:
                | {
                    [nodeKey: string]: DrawflowNode;
                }
                | null
                | undefined = currentScenarioData.scenario?.modeling_data;

            if (CURRENT_DRAWFLOW) {
                // check & transformation of old-data-structure to new-data-structure
                CURRENT_DRAWFLOW =
                    this.scenarioService.transformLegacyDrawflowData(
                        CURRENT_DRAWFLOW,
                    );
                const dataToImport = {
                    drawflow: {
                        Home: {
                            data: CURRENT_DRAWFLOW,
                        },
                    },
                };

                this.editor.import(dataToImport);
                this.setBusColorFlows(CURRENT_DRAWFLOW);
            }
        }

        const d: {
            [nodeKey: string]: DrawflowNode;
        } = this.editor.export().drawflow.Home.data;

        const historySnapshot: {
            data: { [nodeKey: string]: DrawflowNode; };
            hasUndo: boolean;
            hasRedo: boolean;
        } | null = this.scenarioService.restoreDrawflowHistory(d);

        if (historySnapshot) {
            this.restoreDrawflowSnapshot(historySnapshot.data);
            this.hasMoreUndo = historySnapshot.hasUndo;
            this.hasMoreRedo = historySnapshot.hasRedo;
        }
    }

    private DoubleClickOnNode(container: HTMLElement | null) {
        if (!container) return;

        const _this = this;

        container.addEventListener('dblclick', function (e: any) {
            e.preventDefault();
            e.stopPropagation();

            const closestNode = e.target.closest('.drawflow-node');

            if (closestNode) {
                const nodeId = closestNode.id.split('node-')[1];

                _this.showModalEdit(
                    'node',
                    _this.getNodeById(nodeId)?.data.connections,
                    _this.getNodeById(nodeId),
                );
            }
        });
    }

    private updateInputPorts() {
        const module = this.editor.module;
        const nodes = this.editor.drawflow.drawflow[module].data;

        Object.values(nodes).forEach((node) => {
            const nodeElement = document.getElementById('node-' + node.id);

            if (!nodeElement) return;

            Object.keys(node.inputs).forEach((inputName) => {
                const input = node.inputs[inputName];

                const portEl = nodeElement.querySelector(`.input.${inputName}`);
                if (!portEl) return;

                const portName = node.data.ports?.inputs?.find(
                    (port: { code: string; name: string; }) =>
                        port.code === inputName,
                )?.name;
                portEl.setAttribute('title', portName ?? inputName);

                portEl.classList.remove('disabled');
                portEl.classList.toggle(
                    'fixed',
                    node.data.type !== 'bus' && input.connections.length > 0,
                );
            });

            Object.keys(node.outputs).forEach((outputName) => {
                const output = node.outputs[outputName];

                const portEl = nodeElement.querySelector(
                    `.output.${outputName}`,
                );
                if (!portEl) return;

                const portName = node.data.ports?.outputs?.find(
                    (port: { code: string; name: string; }) =>
                        port.code === outputName,
                )?.name;
                portEl.setAttribute('title', portName ?? outputName);

                portEl.classList.remove('un_used');
                portEl.classList.toggle(
                    'fixed',
                    node.data.type !== 'bus' && output.connections.length > 0,
                );
            });
        });
    }

    private manageDrawflowMovementPossibility() {
        this.renderer.listen(this.editor.container, 'mousedown', (e: any) => {
            const port_in = e.target.classList.contains('input');
            const port_out = e.target.classList.contains('output');

            if (port_in || port_out) {
                this.scenarioStateService.setDrawflowMovementState(true);
            }

            const target = e.target as HTMLElement;
            const clickedNode = target.closest('.drawflow-node');

            if (clickedNode) {
                this.scenarioStateService.setDrawflowMovementState(true);
            }
        });

        this.renderer.listen(this.editor.container, 'mouseup', (e: any) => {
            if (!this.canMoveDrawflow) {
                this.scenarioStateService.setDrawflowMovementState(false);
            }
        });
    }

    getNodeById(id: number) {
        if (!this.editor) return;
        return this.editor.getNodeFromId(id);
    }

    connectionMagneticSnap() {
        let isConnecting: boolean = false;
        let snapSource: any = null;
        let snapTarget: any = null;
        let ports_all: NodeListOf<Element>;
        let ports_in: NodeListOf<Element>;
        let ports_out: NodeListOf<Element>;

        this.editor.container.addEventListener('mousedown', (e: any) => {
            if (e.target.classList.contains('output')) {
                isConnecting = true;
            }
        });

        this.editor.container.addEventListener('mouseup', () => {
            isConnecting = false;
            removeAllportsHighlight();

            if (snapTarget)
                getConnectionOfNode(
                    snapTarget.port.parentNode.parentNode,
                    snapTarget.port.getAttribute('class'),
                    snapSource.parentNode.parentNode,
                    snapSource.getAttribute('class'),
                );
            snapTarget = null;
        });

        this.editor.container.addEventListener('mousemove', (e) => {
            ports_all =
                this.editor.container.querySelectorAll('.output, .input');
            ports_in = this.editor.container.querySelectorAll('.input');
            ports_out = this.editor.container.querySelectorAll('.output');

            makeIputPortsHihlight(e);

            if (isConnecting) snapConnection(e);
            // else snapConnection_in(e);
        });

        const removeAllportsHighlight = () => {
            if (!ports_all) return;
            ports_all.forEach((p) => p.classList.remove('magnet-highlight'));
        };

        const makeIputPortsHihlight = (e: any) => {
            let closest: any = null;
            let minDist = Infinity;

            if (isConnecting) {
                ports_in.forEach((port: any) => {
                    const rect = port.getBoundingClientRect();
                    const centerX = rect.left + rect.width / 2;
                    const centerY = rect.top + rect.height / 2;

                    const dist = Math.hypot(
                        centerX - e.clientX,
                        centerY - e.clientY,
                    );

                    if (dist < minDist && dist < 100) {
                        // Adjust threshold for magnetic strength
                        minDist = dist;
                        closest = port;
                    }
                });

                if (closest) {
                    // You can optionally add a visual highlight
                    ports_in.forEach((p) =>
                        p.classList.remove('magnet-highlight'),
                    );

                    closest.classList.add('magnet-highlight');

                    // Optional: Snap the temporary SVG line to this port visually
                    // You would need to manually update the SVG path (trickier but doable)
                } else {
                    ports_in.forEach((p) =>
                        p.classList.remove('magnet-highlight'),
                    );
                }
            } else {
                ports_out.forEach((port: any) => {
                    const rect = port.getBoundingClientRect();
                    const centerX = rect.left + rect.width / 2;
                    const centerY = rect.top + rect.height / 2;

                    const dist = Math.hypot(
                        centerX - e.clientX,
                        centerY - e.clientY,
                    );

                    if (dist < minDist && dist < 100) {
                        // Adjust threshold for magnetic strength
                        minDist = dist;
                        closest = port;
                    }
                });

                if (closest) {
                    snapSource = closest;
                }
            }
        };

        const snapConnection = (e: any) => {
            const connectionPathList = this.editor.container.querySelectorAll(
                '.connection .main-path',
            );
            const connectionPath_current =
                connectionPathList[connectionPathList.length - 1];

            if (!connectionPath_current) return;

            let closest = null;
            let minDist = Infinity;

            ports_in.forEach((port) => {
                const rect = port.getBoundingClientRect();

                const centerX = rect.left + rect.width / 2;
                const centerY = rect.top + rect.height / 2;
                // const centerY = this.getNodePosition(rect.y, 'y') || 0;

                const dist = Math.hypot(
                    centerX - e.clientX,
                    centerY - e.clientY,
                );

                if (dist < minDist && dist < 100) {
                    minDist = dist;
                    closest = {
                        x: centerX,
                        y: centerY,
                        z: this.getNodePosition(rect.y, 'y') || 0,
                        port: port,
                    };
                }
            });

            snapTarget = closest;

            const connectionList =
                this.editor.container.querySelectorAll('.connection');
            const svg = connectionList[connectionList.length - 1];

            if (svg) {
                const svgRect = svg.getBoundingClientRect();

                // Get starting point from d attribute (M x1 y1)
                const d: any = connectionPath_current.getAttribute('d');
                const match = /M\s*(-?\d+(?:\.\d+)?)\s*(-?\d+(?:\.\d+)?)/.exec(
                    d,
                );

                if (!match) return;

                if (snapTarget) {
                    let endX = snapTarget.x - svgRect.left;
                    let endY = snapTarget.y - svgRect.top;

                    const svg_d_param = d
                        .split(' ')
                        .filter((x: string) => x.trim() != '');
                    let new_d_svg_d_param = svg_d_param.splice(
                        0,
                        svg_d_param.length - 2,
                    );

                    new_d_svg_d_param = new_d_svg_d_param.join(' ');

                    endX = this.getNodePosition(snapTarget.x, 'x') || 0;
                    endY = snapTarget.z + 5;

                    const newD = `${new_d_svg_d_param}  ${endX} ${endY}`;
                    connectionPath_current.setAttribute('d', newD);
                }
            }
        };

        const snapConnection_in = (e: any) => {
            const editorEl: any = document.querySelector('#drawflow');
            let previewPath: any = null;
            const SNAP_RADIUS = 50; // px
            const overlay: any = document.querySelector('#magnetic-overlay');

            function createPreviewPath() {
                previewPath = document.createElementNS(
                    'http://www.w3.org/2000/svg',
                    'path',
                );
                previewPath.setAttribute('stroke', 'rgba(0,150,255,0.6)');
                previewPath.setAttribute('stroke-width', '2');
                previewPath.setAttribute('fill', 'none');
                overlay.appendChild(previewPath);
            }

            // Update preview line
            function updatePreview(mouseX: any, mouseY: any, targetEl: any) {
                if (!previewPath) createPreviewPath();

                const rect = targetEl.getBoundingClientRect();
                const inputX = rect.left + rect.width / 2;
                const inputY = rect.top + rect.height / 2;

                // Get coords relative to SVG
                // const svgRect = editorEl
                //     .querySelector('svg')
                const svgRect = overlay.getBoundingClientRect();
                const startX = mouseX - svgRect.left;
                const startY = mouseY - svgRect.top;
                const endX = inputX - svgRect.left;
                const endY = inputY - svgRect.top;

                const path = `M ${startX} ${startY} C ${startX + 50
                    } ${startY}, ${endX - 50} ${endY}, ${endX} ${endY}`;

                previewPath.setAttribute('d', path);
            }

            // Remove preview
            function removePreview() {
                if (previewPath) {
                    previewPath.remove();
                    previewPath = null;
                }
            }

            const outputs = [...editorEl.querySelectorAll('.output')];

            let nearest = null;
            let minDist = SNAP_RADIUS;

            outputs.forEach((out) => {
                const rect = out.getBoundingClientRect();
                const cx = rect.left + rect.width / 2;
                const cy = rect.top + rect.height / 2;
                const dx = e.clientX - cx;
                const dy = e.clientY - cy;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < minDist) {
                    minDist = dist;
                    nearest = out;
                }
            });

            if (nearest) {
                updatePreview(e.clientX, e.clientY, nearest);
            } else {
                removePreview();
            }
        };

        const getConnectionOfNode = (
            node_in: Element,
            portClass_in: string,
            node_out: Element,
            portClass_out: string,
        ) => {
            const nodeId_in = node_in.getAttribute('id')?.split('node-')[1];
            const portName_in = portClass_in?.split(' ')[1];
            const nodeId_out = node_out.getAttribute('id')?.split('node-')[1];
            const portName_out = portClass_out?.split(' ')[1];

            if (nodeId_in && nodeId_out) {
                let newConnection: {
                    input_port: string;
                    input_node: string;
                    output_port: string;
                    output_node: string;
                } = {
                    input_port: portName_in,
                    input_node: nodeId_in?.toString(),
                    output_port: portName_out,
                    output_node: nodeId_out,
                };

                this.editor.addConnection(
                    newConnection.output_node,
                    newConnection.input_node,
                    newConnection.output_port,
                    newConnection.input_port,
                );
            }
        };
    }

    touchStart(e: any) {
        e.preventDefault;

        // this.touchTimer = setTimeout(() => {
        //     // this.touchHolding(e);
        // }, 500);
    }

    touchEnd() {
        if (this.touchTimer) clearTimeout(this.touchTimer);
    }

    touchHolding(e: any) {
        const closestNode = e.target.closest('.drawflow-node');
        const closestEdge = e.target.closest('.main-path');

        if (closestNode || closestEdge) {
            this.showConextMenu(
                e.changedTouches[0].clientX,
                e.changedTouches[0].clientY,
                0,
            );
        }
    }

    allowDrop(ev: any) {
        this.isDragging = true;
        ev.preventDefault();
    }

    onDrop(ev: any) {
        this.isDragging = false;
        if (!this.canMoveDrawflow)
            this.scenarioStateService.setDrawflowMovementState(false);

        ev.preventDefault();

        const nodeType = ev.dataTransfer.getData('id');
        const nodeName = ev.dataTransfer.getData('node');
        const node: DrawflowNode = {
            class: '',
            name: nodeName,
            pos_x: ev.clientX,
            pos_y: ev.clientY,
            data: { type: nodeType },
            inputs: {},
            outputs: {},
            id: -1,
            html: '',
            typenode: true,
        };

        const nodeData: FormModalInfo = {
            title: `${nodeName}`,
            action: { fn: 'submitFormData', label: 'Save' },
            editMode: false,
            node: node,
            data: undefined,
            formData: undefined,
            url: '',
            show: true,
        };

        this.modalStateService.openNodeForm(nodeData);
    }

    setBusColorFlows(drawflowData: any) {
        Object.values(drawflowData).forEach((element: any) => {
            if (element.data.type == 'bus' && element.data.flowsColor)
                this.setBusFlowsColor(element.id, element.data.flowsColor);
        });
    }

    saveCurrentDrawflow(data?: { [nodeKey: string]: DrawflowNode; }) {
        let CURRENT_DRAWFLOW: {
            [nodeKey: string]: DrawflowNode;
        };

        if (!data) {
            CURRENT_DRAWFLOW = this.editor.export().drawflow.Home.data;
        } else {
            CURRENT_DRAWFLOW = data;
        }
        this.scenarioService.saveDrawflow_Storage(CURRENT_DRAWFLOW);
        this.scenarioStateService.setDrawflowData(CURRENT_DRAWFLOW);

        const currentScenarioData: ScenarioBaseInfoModel | null =
            this.scenarioService.restoreBaseInfo_Storage();

        if (currentScenarioData && currentScenarioData.scenario) {
            currentScenarioData.scenario.modeling_data = CURRENT_DRAWFLOW;
            this.scenarioService.saveBaseInfo_Storage(currentScenarioData);
        }
    }

    getNodePosition(position: number, type: 'x' | 'y') {
        if (type == 'x')
            return (
                position *
                (this.editor.precanvas.clientWidth /
                    (this.editor.precanvas.clientWidth *
                        this.editor.zoom)) -
                this.editor.precanvas.getBoundingClientRect().x *
                (this.editor.precanvas.clientWidth /
                    (this.editor.precanvas.clientWidth * this.editor.zoom))
            );
        else if (type == 'y')
            return (
                position *
                (this.editor.precanvas.clientHeight /
                    (this.editor.precanvas.clientHeight *
                        this.editor.zoom)) -
                this.editor.precanvas.getBoundingClientRect().y *
                (this.editor.precanvas.clientHeight /
                    (this.editor.precanvas.clientHeight * this.editor.zoom))
            );
        else return false;
    }

    drawflow_node_add(
        nodeName: string,
        className: string,
        connectionInputs: number,
        connectionOutputs: number,
        nodeData: any = {},
        pos_x: number,
        pos_y: number,
    ) {
        const source_html: string = `
            <div class="img ${nodeData.icon}"></div>
            <div class="drawflow-node__name nodeName">
                <span>
                ${nodeName}
                </span>
            </div>
        `;

        this.editor.addNode(
            nodeName,
            connectionInputs,
            connectionOutputs,
            pos_x,
            pos_y,
            className,
            nodeData,
            source_html,
            false,
        );
        this.saveCurrentDrawflow();
    }

    drawflow_node_update(nodeId: number, nodeType: string, data: any) {
        let currentNode = this.editor.drawflow.drawflow.Home.data[nodeId];

        currentNode.name = data.name;
        currentNode.html = `
            <div class="drawflow-node__name nodeName">
                <span>
                    ${currentNode.name}
                </span>
            </div>

            <div class="img ${data.icon}"></div>
        `;
        this.editor.updateNodeDataFromId(nodeId, data);

        this.toastService.success(
            'Node "' + currentNode.name + '" updated successfully.',
        );

        if (nodeType === 'transformer') {
            // remove/reorder port if it changed
            this.updatePortsAfterEdit({ ...currentNode }, data);
        }

        this.editor.import(this.editor.export());
        this.setBusColorFlows(this.editor.export().drawflow.Home.data);
        this.saveCurrentDrawflow();
        this.editor.dispatch('nodeDataChanged', nodeId);

        if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
            this.onUpdateDrawflow();
    }

    updatePortsAfterEdit(currentNode: any, changedData: any) {
        currentNode.inputs = Object.entries(currentNode.inputs).map(
            ([name]) => ({ name }),
        );
        currentNode.outputs = Object.entries(currentNode.outputs).map(
            ([name]) => ({ name }),
        );

        const syncPorts = (original: any, modified: any, isInput: boolean) => {
            const originalIds = new Set(original.map((item: any) => item.name));
            const modifiedIds = new Set(modified.map((item: any) => item.code));

            // Find removed item(s)
            const removed = original
                .filter((item: any) => !modifiedIds.has(item.name))
                .map((obj: any) => obj.name);

            // Find added item(s)
            const added = modified
                .filter((item: any) => !originalIds.has(item.code))
                .map((obj: any) => obj.code);

            // Add new items
            for (const item of added) {
                isInput
                    ? this.editor.addNodeInput(currentNode.id)
                    : this.editor.addNodeOutput(currentNode.id);
            }

            // Add new items
            for (const item of removed) {
                isInput
                    ? this.editor.removeNodeInput(currentNode.id, item)
                    : this.editor.removeNodeOutput(currentNode.id, item);
            }
        };

        syncPorts(currentNode.inputs, changedData.ports.inputs, true);
        syncPorts(currentNode.outputs, changedData.ports.outputs, false);
    }

    connectionCreated(connection: {
        output_node: string;
        input_node: string;
        output_port: string;
        input_port: string;
    }) {
        let nodeIn = this.getNodeById(+connection.input_node);
        let nodeOut = this.getNodeById(+connection.output_node);
        let followRules = this.checkRules(connection, nodeIn, nodeOut);

        if (nodeIn && nodeOut) {
            const node = nodeIn.data.type != 'bus' ? nodeIn : nodeOut;

            if (followRules && node) {
                const nodeData: EditFormModalInfo = {
                    id: node.data.type.toLocaleLowerCase(),
                    title: `Flow(${nodeOut.name}:${nodeIn.name})`,
                    action: { fn: 'submitFormData', label: 'save' },
                    editMode: false,
                    data: node.data,
                    node: node,
                    _id: node.id,
                    formData: null,
                    url: '',
                    show: true,
                    connection: connection,
                };

                this.modalStateService.openFlowForm(nodeData);
            } else {
                this.removeSingleConnection(connection);
            }
        }
    }

    checkRules(connection: any, nodeIn: any, nodeOut: any) {
        let rule_1 = this.isConnectionThroughBus(nodeIn, nodeOut);

        if (rule_1) {
            let rule_3 = this.hasSingleConnection(connection, nodeIn, nodeOut);

            if (rule_3) {
                return true;
            } else {
                this.alertService.error(
                    'More than 1 connection per port is not allowed.',
                    'Unexpected Connection',
                );

                return false;
            }
        } else {
            this.alertService.error(
                'Please connect assets to each other\n only through a bus node. Interconnecting busses is also not allowed.',
                'Unexpected Connection',
            );

            return false;
        }
    }

    // rule #1
    isConnectionThroughBus(nodeIn: DrawflowNode, nodeOut: DrawflowNode) {
        return (nodeIn.data['type'] === 'bus') !==
            (nodeOut.data['type'] === 'bus');
    }

    // rule #3
    hasSingleConnection(
        connection: any,
        nodeIn: DrawflowNode,
        nodeOut: DrawflowNode,
    ) {
        const inputConnections =
            nodeIn.inputs[connection.input_port].connections;
        const outputConnections =
            nodeOut.outputs[connection.output_port].connections;

        return (
            (nodeIn.data['type'] === 'bus' || inputConnections.length <= 1) &&
            (nodeOut.data['type'] === 'bus' || outputConnections.length <= 1)
        );
    }

    removeSingleConnection(connection: {
        output_node: string;
        input_node: string;
        output_port: string;
        input_port: string;
    }) {
        this.editor.removeSingleConnection(
            connection['output_node'],
            connection['input_node'],
            connection['output_port'],
            connection['input_port'],
        );
    }

    investFieldsToggleVisible() { }

    setFormError(status: boolean, msg: string) {
        this.formError = {
            msg: msg,
            isShow: status,
        };
    }

    _showFormModalNode(nodeId: number, x: number, y: number) {
        this.showConextMenu(x, y, nodeId);
    }

    _showFormModal_edge(nodeId: number, x: number, y: number) {
        this.showConextMenu(x, y, nodeId);
    }

    _toggleFullScreen() {
        this.toggleFullScreen.emit();
    }

    showModalEdit(
        type: 'node' | 'flow',
        connection?: ConnectionInfo,
        node?: DrawflowNode,
        calledByANode?: boolean,
    ) {
        if (this.contextmenu != null) {
            const selectedNode: DrawflowNode | undefined = this.getNodeById(
                this.contextmenu.nodeId,
            );

            if (type == 'node') {
                if (selectedNode) {
                    const nodeData: EditFormModalInfo = {
                        node: selectedNode,
                        id: selectedNode.data.type.toLocaleLowerCase(),
                        title: `Edit: ${selectedNode.name}`,
                        action: { fn: 'submitFormData', label: 'Update' },
                        editMode: true,
                        data: selectedNode.data,
                        _id: +this.contextmenu.nodeId,
                        formData: undefined,
                        url: '',
                        show: true,
                    };

                    this.modalStateService.openNodeForm(nodeData);
                }
            } else if (type == 'flow' && connection && selectedNode) {
                let portIndex;
                let selectedConnectionData!: {
                    baseInfo: {
                        output_node: string;
                        input_node: string;
                        output_port: string;
                        input_port: string;
                    };
                    formInfo: any;
                };
                let connectionDataList = undefined;

                // clicked node isn't a bus
                if (selectedNode.data.type !== 'bus') {
                    const nodeConnections = selectedNode.data['connections'];

                    connectionDataList =
                        connection.source.node.data.type === 'bus'
                            ? nodeConnections['inputs']
                            : nodeConnections['outputs'];

                    portIndex =
                        connection.destination.node.data.type !== 'bus'
                            ? connectionDataList.findIndex(
                                (conn: any) =>
                                    conn.baseInfo.output_node ==
                                    connection.source.node.id &&
                                    conn.baseInfo.input_port ==
                                    connection.destination.port.code,
                            )
                            : connectionDataList.findIndex(
                                (conn: any) =>
                                    conn.baseInfo.input_node ==
                                    connection.destination.node.id &&
                                    conn.baseInfo.output_port ==
                                    connection.source.port.code,
                            );
                } else {
                    const nodeConnections =
                        connection.destination.node.data.type !== 'bus'
                            ? connection.destination.node.data['connections']
                            : connection.source.node.data['connections'];

                    connectionDataList =
                        connection.destination.node.data.type !== 'bus'
                            ? nodeConnections['inputs']
                            : nodeConnections['outputs'];

                    portIndex = connectionDataList.findIndex(
                        (conn: any) =>
                            conn.baseInfo.input_node ==
                            connection.destination.node.id &&
                            conn.baseInfo.input_port ==
                            connection.destination.port.code &&
                            conn.baseInfo.output_node ==
                            connection.source.node.id &&
                            conn.baseInfo.output_port ==
                            connection.source.port.code,
                    );
                }

                selectedConnectionData = connectionDataList[portIndex];
                let _node;

                if (selectedNode.data.type !== 'bus') _node = selectedNode;
                else if (
                    selectedNode.data.type === 'bus' &&
                    connection.destination.node.data.type === 'bus'
                ) {
                    _node = connection.source.node;
                } else _node = connection.destination.node;

                const nodeData: EditFormModalInfo = {
                    id: selectedNode.data.type.toLocaleLowerCase(),
                    title: `Flow(${connection.source.port.name}:${connection.destination.port.name})`,
                    action: { fn: 'submitFormData', label: 'save' },
                    editMode: true,
                    data: selectedConnectionData.formInfo,
                    node: _node,
                    _id: selectedNode.id,
                    formData: null,
                    url: '',
                    show: true,
                    connection: selectedConnectionData.baseInfo,
                };

                this.modalStateService.openFlowForm(nodeData);
            }

            this.unShowConextMenu();
        } else if (type == 'node' && node) {
            const nodeConnections_in = this.buildInputConnections(node);
            const nodeConnections_out = this.buildOutputConnections(node);

            let _connection!: {
                in: ConnectionInfo | null;
                out: ConnectionInfo | null;
            };

            if (
                node.data.type == 'source' ||
                node.data.type == 'genericStorage' ||
                node.data.type == 'sink'
            )
                _connection = {
                    in: nodeConnections_in.length
                        ? nodeConnections_in[0]
                        : null,
                    out: nodeConnections_out.length
                        ? nodeConnections_out[0]
                        : null,
                };

            const nodeData: EditFormModalInfo = {
                id: node.data.type.toLocaleLowerCase(),
                node: node,
                title: `Edit: ${node.name}`,
                action: { fn: 'submitFormData', label: 'Update' },
                editMode: true,
                data: node.data,
                _id: node.id,
                formData: null,
                url: '',
                show: true,
                connection_singleInOut: _connection,
            };

            this.modalStateService.closeFlowForm();
            this.modalStateService.openNodeForm(nodeData);
        } else if (type == 'flow' && connection && node) {
            let portIndex;
            let selectedConnectionData!: {
                baseInfo: {
                    output_node: string;
                    input_node: string;
                    output_port: string;
                    input_port: string;
                };
                formInfo: any;
            };
            let connectionDataList = undefined;

            // clicked node isn't a bus
            if (node.data.type !== 'bus') {
                const nodeConnections = node.data['connections'];

                connectionDataList =
                    connection.source.node.data.type === 'bus'
                        ? nodeConnections['inputs']
                        : nodeConnections['outputs'];

                portIndex =
                    connection.destination.node.data.type !== 'bus'
                        ? connectionDataList.findIndex(
                            (conn: any) =>
                                conn.baseInfo.output_node ==
                                connection.source.node.id &&
                                conn.baseInfo.input_port ==
                                connection.destination.port.code,
                        )
                        : connectionDataList.findIndex(
                            (conn: any) =>
                                conn.baseInfo.input_node ==
                                connection.destination.node.id &&
                                conn.baseInfo.output_port ==
                                connection.source.port.code,
                        );
            } else {
                const nodeConnections =
                    connection.destination.node.data.type !== 'bus'
                        ? connection.destination.node.data['connections']
                        : connection.source.node.data['connections'];

                connectionDataList =
                    connection.destination.node.data.type !== 'bus'
                        ? nodeConnections['inputs']
                        : nodeConnections['outputs'];

                portIndex = connectionDataList.findIndex(
                    (conn: any) =>
                        conn.baseInfo.input_node ==
                        connection.destination.node.id &&
                        conn.baseInfo.input_port ==
                        connection.destination.port.code &&
                        conn.baseInfo.output_node ==
                        connection.source.node.id &&
                        conn.baseInfo.output_port ==
                        connection.source.port.code,
                );
            }

            selectedConnectionData = connectionDataList[portIndex];
            let _node;

            if (node.data.type !== 'bus') _node = node;
            else if (
                node.data.type === 'bus' &&
                connection.destination.node.data.type === 'bus'
            ) {
                _node = connection.source.node;
            } else _node = connection.destination.node;

            const nodeData: EditFormModalInfo = {
                id: node.data.type.toLocaleLowerCase(),
                title: `Flow(${connection.source.port.name}:${connection.destination.port.name})`,
                action: { fn: 'submitFormData', label: 'save' },
                editMode: true,
                data: selectedConnectionData.formInfo,
                node: _node,
                connection: selectedConnectionData.baseInfo,
                _id: node.id,
                formData: null,
                url: '',
                show: true,
                calledByANode,
            };

            this.modalStateService.closeNodeForm();
            this.modalStateService.openFlowForm(nodeData);
        }
    }

    async deleteSelectedNode() {
        if (this.contextmenu != null && this.contextmenu.nodeId) {
            const node: DrawflowNode | undefined = this.getNodeById(
                this.contextmenu.nodeId,
            );
            this.unShowConextMenu();
            if (node) {
                const confirmed = await this.alertService.confirm(
                    `Removing node: ${node.name}`,
                );

                if (confirmed) {
                    if (node.data.type != 'bus') {
                        // remove all it's related conns from bus
                        for (const key in node.inputs) {
                            if (!Object.hasOwn(node.inputs, key)) continue;

                            for (const portName in node.inputs) {
                                if (!Object.hasOwn(node.inputs, portName))
                                    continue;

                                node.inputs[portName].connections.forEach(
                                    (connection: any) => {
                                        this.deleteConnectionData({
                                            input_node: node.id,
                                            input_port: portName,
                                            output_node: connection.node,
                                            output_port: connection.output,
                                        });
                                    },
                                );
                            }
                        }

                        for (const key in node.outputs) {
                            if (!Object.hasOwn(node.outputs, key)) continue;

                            for (const portName in node.outputs) {
                                if (!Object.hasOwn(node.outputs, portName))
                                    continue;

                                // connections
                                node.outputs[portName].connections.forEach(
                                    (connection: any) => {
                                        this.deleteConnectionData({
                                            input_node: connection.node,
                                            input_port: connection.output,
                                            output_node: node.id,
                                            output_port: portName,
                                        });
                                    },
                                );
                            }
                        }
                    } else {
                        node.inputs['input_1'].connections.forEach(
                            (el_bus: { input: string; node: string; }) => {
                                // remove connection data in node.data
                                const nodeOut: DrawflowNode =
                                    this.editor.drawflow.drawflow.Home.data[
                                    +el_bus.node
                                    ];

                                nodeOut.data.connections.outputs.forEach(
                                    (el_node: any, i: number) => {
                                        if (
                                            el_node.baseInfo.output_node ===
                                            el_bus.node &&
                                            el_node.baseInfo.output_port ===
                                            el_bus.input
                                        ) {
                                            nodeOut.data.connections.outputs.splice(
                                                i,
                                            );
                                        }
                                    },
                                );
                            },
                        );
                    }

                    this.editor.removeNodeId(`node-${node.id}`);
                    this.saveCurrentDrawflow();
                    this.toastService.info(
                        `Node: ${node.name} deleted successfully!`,
                    );
                }
            }
        }
    }

    // R-Click event , Touching events
    private buildInputConnections(node: any): any[] {
        const result: any[] = [];

        node.data.ports.inputs?.forEach((input: any) => {
            node.inputs[input.code]?.connections.forEach((conn: any) => {
                const source = this.getNodeById(conn.node);

                if (source) {
                    result.push({
                        source: {
                            node: source,
                            port: source.data.ports.outputs.find(
                                (p: any) => p.code === conn.input,
                            ),
                        },
                        destination: {
                            node,
                            port: input,
                        },
                    });
                }
            });
        });

        return result;
    }

    private buildOutputConnections(node: any): any[] {
        const result: any[] = [];

        node.data.ports.outputs?.forEach((output: any) => {
            node.outputs[output.code]?.connections.forEach((conn: any) => {
                const dest = this.getNodeById(conn.node);

                if (dest) {
                    result.push({
                        source: {
                            node,
                            port: output,
                        },
                        destination: {
                            node: dest,
                            port: dest.data.ports.inputs.find(
                                (p: any) => p.code === conn.output,
                            ),
                        },
                    });
                }
            });
        });

        return result;
    }

    showConextMenu(x: any, y: any, nodeId: number) {
        const MENU_WIDTH = 160;
        const ACTIONS_WIDTH = 180;

        const direction: 'left' | 'right' =
            x + MENU_WIDTH + ACTIONS_WIDTH > window.innerWidth
                ? 'left'
                : 'right';

        const currentNode = this.getNodeById(nodeId);
        if (currentNode) {
            const nodeConnections_in = this.buildInputConnections(currentNode);
            const nodeConnections_out =
                this.buildOutputConnections(currentNode);

            this.contextmenu = {
                show: true,
                x: direction === 'left' ? x - MENU_WIDTH : x,
                y,
                direction,
                nodeId,
                nodeType: currentNode.data.type,
                nodePorts: currentNode.data.ports,
                nodeConnections: {
                    in: nodeConnections_in,
                    out: nodeConnections_out,
                },
                nodeFlowsColor: currentNode.data.flowsColor ?? '#000000',
                showColorPicker: false,
            };
        }

        this.cdr.detectChanges();
    }

    flipSelectedNode() {
        this.changeNodeOrientation('flip');
    }

    rotateSelectedNode() {
        this.changeNodeOrientation('rotate');
    }

    private changeNodeOrientation(action: 'flip' | 'rotate') {
        if (!this.contextmenu) return;

        const nodeId = this.contextmenu.nodeId;
        const node = this.editor.drawflow.drawflow.Home.data[nodeId];
        if (!node) return;

        const classes = new Set(
            (node.class ?? '').split(/\s+/).filter(Boolean),
        );

        if (action === 'flip') {
            if (node.data.type !== 'genericStorage') return;
            if (classes.has('ui-flipped')) classes.delete('ui-flipped');
            else classes.add('ui-flipped');
        } else {
            const rotationClasses = [
                'ui-rotated-90',
                'ui-rotated-180',
                'ui-rotated-270',
            ];
            const currentRotation = rotationClasses.findIndex((className) =>
                classes.has(className),
            );
            rotationClasses.forEach((className) => classes.delete(className));

            const currentStep = currentRotation === -1 ? 0 : currentRotation + 1;
            const nextRotation = ((currentStep + 1) % 4) * 90;
            if (nextRotation) classes.add(`ui-rotated-${nextRotation}`);
        }

        node.class = [...classes].join(' ');
        this.updateNodeOrientation(nodeId);
        this.scheduleConnectionRedraw();
        this.saveCurrentDrawflow();

        const historyResult = this.scenarioService.recordDrawflowHistory(
            this.editor.export().drawflow.Home.data,
        );
        if (historyResult) {
            this.hasMoreUndo = historyResult.hasUndo;
            this.hasMoreRedo = historyResult.hasRedo;
        }

        this.unShowConextMenu();

        if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
            this.onUpdateDrawflow();
    }

    private updateNodeOrientations() {
        const nodes = this.editor.drawflow.drawflow[this.editor.module].data;
        Object.values(nodes).forEach((node) =>
            this.updateNodeOrientation(node.id),
        );
        this.scheduleConnectionRedraw();
    }

    private updateNodeOrientation(nodeId: number) {
        const node = this.editor.drawflow.drawflow.Home.data[nodeId];
        const nodeElement = document.getElementById(`node-${nodeId}`);
        if (!node || !nodeElement) return;

        const classes = (node.class ?? '').split(/\s+/);
        const flipped = classes.includes('ui-flipped');
        const rotationClass = classes.find((className) =>
            /^ui-rotated-(90|180|270)$/.test(className),
        );
        const rotation = rotationClass
            ? Number(rotationClass.substring('ui-rotated-'.length))
            : 0;
        const ports = nodeElement.querySelectorAll<HTMLElement>(
            '.input, .output',
        );

        nodeElement.classList.toggle('ui-flipped', flipped);
        ['ui-rotated-90', 'ui-rotated-180', 'ui-rotated-270'].forEach(
            (className) => nodeElement.classList.remove(className),
        );
        if (rotationClass) nodeElement.classList.add(rotationClass);

        const width = nodeElement.offsetWidth;
        const height = nodeElement.offsetHeight;
        const nodeRect = nodeElement.getBoundingClientRect();
        const zoom = this.editor.zoom || 1;

        ports.forEach((port) => {
            if (this.originalPortPositions.has(port)) return;

            const portRect = port.getBoundingClientRect();
            this.originalPortPositions.set(port, {
                x:
                    (portRect.left +
                        portRect.width / 2 -
                        nodeRect.left) /
                    zoom,
                y:
                    (portRect.top +
                        portRect.height / 2 -
                        nodeRect.top) /
                    zoom,
            });
        });

        nodeElement
            .querySelectorAll<HTMLElement>('.inputs, .outputs')
            .forEach((portGroup) => {
                portGroup.style.position = 'static';
                portGroup.style.top = 'auto';
                portGroup.style.right = 'auto';
                portGroup.style.bottom = 'auto';
                portGroup.style.left = 'auto';
            });

        ports.forEach((port) => {
            const originalPosition = this.originalPortPositions.get(port);
            if (!originalPosition) return;

            const normalizedX = originalPosition.x / width;
            const normalizedY = originalPosition.y / height;
            const x = flipped ? 1 - normalizedX : normalizedX;
            let rotatedX: number;
            let rotatedY: number;

            switch (rotation) {
                case 90:
                    rotatedX = 1 - normalizedY;
                    rotatedY = x;
                    break;
                case 180:
                    rotatedX = 1 - x;
                    rotatedY = 1 - normalizedY;
                    break;
                case 270:
                    rotatedX = normalizedY;
                    rotatedY = 1 - x;
                    break;
                default:
                    rotatedX = x;
                    rotatedY = normalizedY;
            }

            port.style.position = 'absolute';
            port.style.left = `${rotatedX * width - port.offsetWidth / 2}px`;
            port.style.top = `${rotatedY * height - port.offsetHeight / 2}px`;
            port.style.right = 'auto';
            port.style.bottom = 'auto';
            port.style.margin = '0';
        });
    }

    private scheduleConnectionRedraw() {
        if (this.connectionRedrawScheduled) return;

        this.connectionRedrawScheduled = true;
        requestAnimationFrame(() => {
            this.connectionRedrawScheduled = false;
            this.redrawConnectionRoutes();
        });
    }

    private redrawConnectionRoutes() {
        const nodes = this.editor.drawflow.drawflow[this.editor.module].data;
        const canvasRect = this.editor.precanvas.getBoundingClientRect();
        const zoom = this.editor.zoom || 1;

        this.editor.container
            .querySelectorAll<SVGElement>('.connection')
            .forEach((connection) => {
                const classes = Array.from(connection.classList);
                const inputNodeClass = classes.find((name) =>
                    name.startsWith('node_in_node-'),
                );
                const outputNodeClass = classes.find((name) =>
                    name.startsWith('node_out_node-'),
                );
                const inputPortClass = classes.find((name) =>
                    /^input_\d+$/.test(name),
                );
                const outputPortClass = classes.find((name) =>
                    /^output_\d+$/.test(name),
                );
                const path = connection.querySelector<SVGPathElement>(
                    '.main-path',
                );

                if (
                    !inputNodeClass ||
                    !outputNodeClass ||
                    !inputPortClass ||
                    !outputPortClass ||
                    !path ||
                    connection.querySelector('.point')
                )
                    return;

                const inputNodeId = inputNodeClass.substring(
                    'node_in_node-'.length,
                );
                const outputNodeId = outputNodeClass.substring(
                    'node_out_node-'.length,
                );
                const inputNode = nodes[inputNodeId];
                const outputNode = nodes[outputNodeId];
                const inputElement = document
                    .getElementById(`node-${inputNodeId}`)
                    ?.querySelector<HTMLElement>(`.${inputPortClass}`);
                const outputElement = document
                    .getElementById(`node-${outputNodeId}`)
                    ?.querySelector<HTMLElement>(`.${outputPortClass}`);

                if (!inputNode || !outputNode || !inputElement || !outputElement)
                    return;

                const inputRect = inputElement.getBoundingClientRect();
                const outputRect = outputElement.getBoundingClientRect();
                const start = {
                    x:
                        (outputRect.left +
                            outputRect.width / 2 -
                            canvasRect.left) /
                        zoom,
                    y:
                        (outputRect.top +
                            outputRect.height / 2 -
                            canvasRect.top) /
                        zoom,
                };
                const end = {
                    x:
                        (inputRect.left +
                            inputRect.width / 2 -
                            canvasRect.left) /
                        zoom,
                    y:
                        (inputRect.top +
                            inputRect.height / 2 -
                            canvasRect.top) /
                        zoom,
                };
                const startDirection = this.getPortDirection(
                    outputNode,
                    'output',
                );
                const endDirection = this.getPortDirection(inputNode, 'input');
                const controlLength = Math.max(
                    40,
                    Math.min(120, Math.hypot(end.x - start.x, end.y - start.y) * 0.4),
                );
                const controlStart = {
                    x: start.x + startDirection.x * controlLength,
                    y: start.y + startDirection.y * controlLength,
                };
                const controlEnd = {
                    x: end.x + endDirection.x * controlLength,
                    y: end.y + endDirection.y * controlLength,
                };

                path.setAttribute(
                    'd',
                    `M ${start.x} ${start.y} C ${controlStart.x} ${controlStart.y} ${controlEnd.x} ${controlEnd.y} ${end.x} ${end.y}`,
                );
            });
    }

    private getPortDirection(
        node: DrawflowNode,
        portType: 'input' | 'output',
    ) {
        const classes = (node.class ?? '').split(/\s+/);
        const flipped = classes.includes('ui-flipped');
        const rotationClass = classes.find((className) =>
            /^ui-rotated-(90|180|270)$/.test(className),
        );
        const rotation = rotationClass
            ? Number(rotationClass.substring('ui-rotated-'.length))
            : 0;
        const radians = (rotation * Math.PI) / 180;
        const directionX = (portType === 'output' ? 1 : -1) *
            (flipped ? -1 : 1);

        return {
            x: directionX * Math.cos(radians),
            y: directionX * Math.sin(radians),
        };
    }

    unShowConextMenu() {
        this.contextmenu = null;
        this.cdr.detectChanges();
    }

    listenNodeDBClick() {
        document.addEventListener('dblclick', (e: any) => {
            const closestNode = e.target.closest('.drawflow-node');
            const closestEdge = e.target.closest('.main-path');

            // event.target.closest('.drawflow_content_node') != null ||
            //     event.target.classList[0] === 'drawflow-node' ||
            //     event.target.classList[0] === 'main-path'

            if (closestNode) {
                // const nodeType = closestNode
                //     .querySelector('.box')
                //     .getAttribute('asset_type_name');

                this.selected_nodeId = closestNode.id.split('node-')[1];
                this._showFormModalNode(
                    this.selected_nodeId,
                    e.clientX,
                    e.clientY,
                );
            }

            if (closestEdge) {
                this._showFormModal_edge(
                    this.selected_nodeId,
                    e.clientX,
                    e.clientY,
                );
            }
        });
    }

    async clearGridModel() {
        const confirmed = await this.alertService.confirm(
            'This will clear the whole grid model! This will not actually delete any asset from the scenario. You will need to save after clearing for the changes to actually take effect.',
            undefined,
            'Yes, clear everything!',
            undefined,
            'warning',
        );

        if (confirmed) {
            this.editor.clearModuleSelected();
            this.editor.nodeId = 1;
            this.scenarioService.removeDrawflow_Data();
            this.saveCurrentDrawflow();
            this.toastService.info(`Cleaned the grid model successfully!`);

            if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
                this.onUpdateDrawflow();
        }
    }

    // flow - submit form
    saveConnectionInNode(connection: any, editMode: boolean, data: any) {
        let node, connections;

        if (
            this.editor.drawflow.drawflow.Home.data[connection.output_node].data
                .type !== 'bus'
        ) {
            node =
                this.editor.drawflow.drawflow.Home.data[connection.output_node];
            connections = node.data.connections.outputs;

            this.updateBusFlowsColor(connection.input_node);
        } else {
            node =
                this.editor.drawflow.drawflow.Home.data[connection.input_node];
            connections = node.data.connections.inputs;

            this.updateBusFlowsColor(connection.output_node);
        }

        if (!editMode) {
            connections.push({
                baseInfo: connection,
                formInfo: data,
            });
        } else {
            const index = connections.findIndex(
                (conn: any) =>
                    (conn.baseInfo.input_node == node.id &&
                        conn.baseInfo.output_node == connection.output_node) ||
                    (conn.baseInfo.output_node == node.id &&
                        conn.baseInfo.input_node == connection.input_node),
            );

            connections[index].formInfo = data;
        }

        this.saveCurrentDrawflow();

        if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
            this.onUpdateDrawflow();

        const d: {
            [nodeKey: string]: DrawflowNode;
        } = this.editor.export().drawflow.Home.data;
        const historyResult:
            | {
                hasUndo: boolean;
                hasRedo: boolean;
            }
            | undefined = this.scenarioService.recordDrawflowHistory(d);
        if (historyResult) {
            this.hasMoreUndo = historyResult.hasUndo;
            this.hasMoreRedo = historyResult.hasRedo;
        }
    }

    async deleteFlow(
        node_source: {
            node: { id: number; name: string; };
            port: { id: number; name: string; code: string; };
        },
        node_destination: {
            node: { id: number; name: string; };
            port: { id: number; name: string; code: string; };
        },
    ) {
        this.unShowConextMenu();

        const confirmed = await this.alertService.confirm(
            `Removing connection from ${node_source.node.name} to ${node_destination.node.name}`,
            undefined,
            'Yes!',
            undefined,
            'warning',
        );

        if (confirmed) {
            const currentConnection = {
                output_node: node_source.node.id,
                output_port: node_source.port.code,
                input_node: node_destination.node.id,
                input_port: node_destination.port.code,
            };

            this.editor.removeSingleConnection(
                node_source.node.id,
                node_destination.node.id,
                node_source.port.code,
                node_destination.port.code,
            );
            this.deleteConnectionData(currentConnection);
            this.saveCurrentDrawflow();

            if (this.scenarioStateService.getUserModelingState()?.autoUpdate)
                this.onUpdateDrawflow();
        }
    }

    deleteConnectionData(connection: {
        output_node: number;
        output_port: string;
        input_node: number;
        input_port: string;
    }) {
        let connectionList;
        let source:
            | {
                id: number;
                port: string;
            }
            | undefined;
        let destination:
            | {
                id: number;
                port: string;
            }
            | undefined;
        let node!: DrawflowNode;
        let index = -1;

        if (
            this.editor.drawflow.drawflow.Home.data[connection.input_node].data
                .type === 'bus'
        ) {
            node =
                this.editor.drawflow.drawflow.Home.data[connection.output_node];

            source = {
                id: connection.output_node,
                port: connection.output_port,
            };
            destination = {
                id: connection.input_node,
                port: connection.input_port,
            };
        } else if (
            this.editor.drawflow.drawflow.Home.data[connection.output_node].data
                .type === 'bus'
        ) {
            node =
                this.editor.drawflow.drawflow.Home.data[connection.input_node];

            source = {
                id: connection.output_node,
                port: connection.output_port,
            };
            destination = {
                id: connection.input_node,
                port: connection.input_port,
            };
        }

        connectionList = node.data['connections'];

        if (destination && node.id == destination.id) {
            index = connectionList['inputs'].findIndex(
                (conn: any) =>
                    conn.baseInfo.input_node == node.id &&
                    conn.baseInfo.output_node == connection.output_node &&
                    conn.baseInfo.output_port == connection.output_port,
            );

            connectionList['inputs'].splice(index, 1);
        } else if (source && node.id == source.id) {
            index = connectionList['outputs'].findIndex(
                (conn: any) =>
                    conn.baseInfo.output_node == node.id &&
                    conn.baseInfo.input_node == connection.input_node &&
                    conn.baseInfo.input_port == connection.input_port,
            );
            connectionList['outputs'].splice(index, 1);
        }
    }

    getData() {
        const drawflowData = this.editor.export().drawflow.Home.data;
        return drawflowData;
    }

    onChangeBusFlowsColor(e: any) {
        const currentNode: DrawflowNode | undefined = this.getNodeById(
            this.contextmenu!.nodeId,
        );

        if (currentNode) {
            currentNode.data.flowsColor = e.value;
            this.drawflow_node_update(
                this.contextmenu!.nodeId,
                'bus',
                currentNode.data,
            );
            this.setBusFlowsColor(this.contextmenu!.nodeId, e.value);
        }
        if (this.contextmenu) this.unShowConextMenu();
    }

    setBusFlowsColor(nodeId: number, color: string) {
        const connections = document.querySelectorAll(
            `#drawflow .connection.node_out_node-${nodeId} path , #drawflow .connection.node_in_node-${nodeId} path`,
        );

        connections.forEach((connection: Element) => {
            (connection as HTMLElement).style.stroke = color;
        });
    }

    updateBusFlowsColor(nodeId: number) {
        const node = this.getNodeById(nodeId);
        const connections = document.querySelectorAll(
            `#drawflow .connection.node_out_node-${nodeId} path , #drawflow .connection.node_in_node-${nodeId} path`,
        );

        if (node)
            connections.forEach((connection: Element) => {
                (connection as HTMLElement).style.stroke = node.data.flowsColor;
            });
    }

    onStartSimulation() {
        this.startSimulation.emit();
    }

    onUpdateDrawflow() {
        const data: ScenarioUpdatedModel = {
            project: this.scenarioStateService.getScenarioData()
                ?.project as ScenarioUpdatedModel_project,
            scenario: this.scenarioStateService.getScenarioData()
                ?.scenario as ScenarioUpdatedModel_scenario,
        };
        const CURRENT_DRAWFLOW: {
            [nodeKey: string]: DrawflowNode;
        } = this.editor.export().drawflow.Home.data;
        data.scenario.modeling_data = CURRENT_DRAWFLOW;

        this.updateScenario.emit(data);
    }

    toggleToolBar() {
        this.toolBar.isPinnedOpen = !this.toolBar.isPinnedOpen;
        this.toolBar.isOpen = this.toolBar.isPinnedOpen;
    }

    openToolBar() {
        if (!this.toolBar.isPinnedOpen) {
            this.toolBar.isOpen = true;
        }
    }

    closeToolBar() {
        if (!this.toolBar.isPinnedOpen) {
            this.toolBar.isOpen = false;
        }
    }

    showModal_Simulation() {
        const _scenario: ScenarioUpdatedModel_scenario =
            this.scenarioStateService.getScenarioData()
                ?.scenario as ScenarioUpdatedModel_scenario;

        this.modalStateService.openSimulation({ scenarioId: _scenario.id });
    }

    showModal_ScenarioConfiguration() {
        const scenario = this.scenarioStateService.getScenarioData()?.scenario;
        const defaultId =
            this.scenarioService.restoreBaseInfo_Storage()?.scenario?.defaultConfigId ??
            '';
        this.modalStateService.openScenarioConfiguration({
            scenarioId: scenario?.id,
            scenarioName: scenario?.name,
            defaultId,
        });
    }

    onColorPicker(e: any) {
        if (!this.contextmenu) return;
        this.contextmenu.showColorPicker = true;
    }

    toggleDrawflowMovement() {
        const currentState = this.canMoveDrawflow;
        this.canMoveDrawflow = !currentState;
        this.scenarioStateService.setDrawflowMovementState(!currentState);

        this.toastService.info(
            `Drawflow movement ${!currentState ? 'enabled' : 'disabled'}!`,
        );
    }

    openUploadData() {
        this.modalStateService.openUploadData();
    }

    importData(data: { [nodeKey: string]: DrawflowNode; }) {
        let CURRENT_DRAWFLOW:
            | {
                [nodeKey: string]: DrawflowNode;
            }
            | null
            | undefined = data;

        if (CURRENT_DRAWFLOW) {
            // check & transformation of old-data-structure to new-data-structure
            CURRENT_DRAWFLOW =
                this.scenarioService.transformLegacyDrawflowData(
                    CURRENT_DRAWFLOW,
                );
        }

        this.editor.import({
            drawflow: {
                Home: {
                    data,
                },
            },
        });
        setTimeout(() => {
            this.editor.import(this.editor.export());
            this.editor.zoom_refresh();
        }, 100);
    }

    async downloadData() {
        const downloadChoice = await this.alertService.confirm(
            'Choose which data to download:',
            'Download Data',
            'Scenario + config data',
            undefined,
            'question',
            'Just scenario data',
        );

        if (downloadChoice !== 'cancel') {
            const includeConfigurations = downloadChoice === 'confirm';
            const scenarioData = this.scenarioStateService.getScenarioData();
            const { scenarioList, ...project } =
                scenarioData?.project as ScenarioUpdatedModel_project;

            const data: ScenarioUpdatedModel = {
                project,
                scenario: scenarioData?.scenario as ScenarioUpdatedModel_scenario,
            };

            let exportData:
                | ScenarioUpdatedModel
                | (ScenarioUpdatedModel & { configurations: unknown[]; }) = data;

            if (includeConfigurations) {
                const scenario = scenarioData?.scenario;
                const scenarioKey =
                    scenario?.id ?? scenario?.name ?? 'current';
                let configurations: unknown[] = [];

                try {
                    const storedConfigurations = sessionStorage.getItem(
                        `scenario-configurations:${scenarioKey}`,
                    );
                    if (storedConfigurations) {
                        const parsedConfigurations: unknown = JSON.parse(
                            storedConfigurations,
                        );
                        if (!Array.isArray(parsedConfigurations)) {
                            throw new Error(
                                'Stored scenario configurations must be an array.',
                            );
                        }
                        configurations = parsedConfigurations;
                    }
                } catch (error) {
                    console.error('Failed to read scenario configurations:', error);
                    await this.alertService.error(
                        'Unable to read saved configurations from this browser session.',
                    );
                    return;
                }

                exportData = { ...data, configurations };
            }

            const file = new Blob([JSON.stringify(exportData)], {
                type: 'application/json',
            });

            const url = URL.createObjectURL(file);
            const link = document.createElement('a');

            link.href = url;
            link.download = `drawflow_${new Date().toISOString()}.json`;
            link.click();
            URL.revokeObjectURL(url);
        }
    }

    private restoreDrawflowSnapshot(snapshot: {
        [nodeKey: string]: DrawflowNode;
    }) {
        // const restoredSnapshot = this.cloneDrawflow(snapshot);
        this.editor.import({
            drawflow: {
                Home: {
                    data: snapshot,
                },
            },
        });
        this.setBusColorFlows(snapshot);
    }

    undoChanges() {
        const historySnapshot:
            | {
                data: { [nodeKey: string]: DrawflowNode; };
                hasMoreUndo: boolean;
                hasMoreRedo: boolean;
            }
            | undefined = this.scenarioService.undoScenarioChange();

        if (historySnapshot) {
            this.restoreDrawflowSnapshot(historySnapshot.data);
            this.hasMoreUndo = historySnapshot.hasMoreUndo;
            this.hasMoreRedo = historySnapshot.hasMoreRedo;
        }
    }

    redoChanges() {
        const historySnapshot = this.scenarioService.redoScenarioChange();

        if (historySnapshot) {
            this.restoreDrawflowSnapshot(historySnapshot.data);
            this.hasMoreUndo = historySnapshot.hasMoreUndo;
            this.hasMoreRedo = historySnapshot.hasMoreRedo;
        }
    }

    ngOnDestroy() {
        this.removeConnectionHighlightMouseupListener?.();
        this.removeConnectionHighlightMousemoveListener?.();
        this.scenarioService.clearDrawflowHistory();
    }
}

class Drawflowoverride extends Drawflow {
    removeConnection(e: any) { }
}
