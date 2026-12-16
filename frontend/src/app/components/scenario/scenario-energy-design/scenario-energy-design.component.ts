import { CommonModule } from '@angular/common';
import {
    Component,
    EventEmitter,
    inject,
    Output,
    ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import Drawflow, { DrawflowNode } from 'drawflow';
import { finalize } from 'rxjs';
import { ContentLayoutService } from '../../../core/layout/services/content-layout.service';
import { InputType } from '../../../shared/models/generic.model';
import { AlertService } from '../../../shared/services/alert.service';
import { LoadingService } from '../../../shared/services/loading.service';
import { ToastService } from '../../../shared/services/toast.service';
import { IconType } from '../models/node.model';
import { ScenarioUpdatedModel } from '../models/scenario.model';
import { EnergyDesignService } from '../services/energy-design.service';
import { FlowService } from '../services/flow.service';
import { ScenarioStateService } from '../services/scenario-state.service';
import { ScenarioService } from '../services/scenario.service';
import { EnergyComponentsComponent } from './energy-components/energy-components.component';
import { EnergyDrawflowComponent } from './energy-drawflow/energy-drawflow.component';
import { FormComponent } from './form/form.component';
import { ModalComponent } from './modal/modal.component';
import { CalculatorModalComponent } from './modals/calculator-modal/calculator-modal.component';
import { FlowFormModalComponent } from './modals/flow-form-modal/flow-form-modal.component';
import { IconPickerModalComponent } from './modals/icon-picker-modal/icon-picker-modal.component';
import { ModalState, ModalStateService } from './modals/modal-state.service';
import { NodeFormModalComponent } from './modals/node-form-modal/node-form-modal.component';
import { RangeModalComponent } from './modals/range-modal/range-modal.component';
import { ScenarioConfigurationModalComponent } from './modals/scenario-configuration-modal/scenario-configuration-modal.component';
import { SimulationModalComponent } from './modals/simulation-modal/simulation-modal.component';
import { TimeSeriesModalComponent } from './modals/time-series-modal/time-series-modal.component';
import { UploadDataComponent } from './modals/upload-data/upload-data.component';
import {
    ConnectionInfo,
    FormModalInfo,
} from './models/scenario-energy-design.model';
import { ModeOption } from './time-series/time-series.component';

@Component({
    selector: 'app-scenario-energy-design',
    imports: [
        CommonModule,
        FormsModule,
        EnergyComponentsComponent,
        EnergyDrawflowComponent,
        NodeFormModalComponent,
        FlowFormModalComponent,
        CalculatorModalComponent,
        TimeSeriesModalComponent,
        SimulationModalComponent,
        IconPickerModalComponent,
        UploadDataComponent,
        RangeModalComponent,
        ScenarioConfigurationModalComponent,
    ],
    templateUrl: './scenario-energy-design.component.html',
    styleUrl: './scenario-energy-design.component.scss',
})
export class ScenarioEnergyDesignComponent {
    components: any;
    editor!: Drawflow;
    editMode: boolean = false;
    isFullscreen: boolean = false;

    formError: { msg: string | null; isShow: boolean; } = {
        msg: '',
        isShow: false,
    };
    formCalError: any = {
        msg: '',
        isShow: false,
    };

    formModal_calculator: any = {
        show: false,
        title: 'EP Costs Calculator',
        action: {
            label: undefined,
            fn: undefined,
        },
    };

    formModalSetup: any = {
        visibility: {
            setup: true,
            constaints: false,
        },
    };

    @Output() startSimulation: EventEmitter<void> = new EventEmitter<void>();
    @Output() updateScenario: EventEmitter<ScenarioUpdatedModel> =
        new EventEmitter<ScenarioUpdatedModel>();
    @Output() goToSetupPage: EventEmitter<void> = new EventEmitter<void>();

    @ViewChild(EnergyDrawflowComponent)
    energyDrawflowComponent!: EnergyDrawflowComponent;
    @ViewChild('form')
    formComponent!: FormComponent;
    @ViewChild(ModalComponent)
    modalComponent!: ModalComponent;
    @ViewChild(NodeFormModalComponent)
    nodeFormModalComponent!: NodeFormModalComponent;
    @ViewChild(FlowFormModalComponent)
    flowFormModalComponent!: FlowFormModalComponent;
    @ViewChild(UploadDataComponent)
    uploadDataComponent!: UploadDataComponent;

    contentLayoutService = inject(ContentLayoutService);
    energyDesignService = inject(EnergyDesignService);
    scenarioService = inject(ScenarioService);
    flowService = inject(FlowService);
    toastService = inject(ToastService);
    modalStateService = inject(ModalStateService);
    scenarioStateService = inject(ScenarioStateService);
    alertService = inject(AlertService);
    loadingService = inject(LoadingService);
    router = inject(Router);




    toggleFullScreen() {
        this.isFullscreen = !this.isFullscreen;
        this.contentLayoutService.setScreenFull(this.isFullscreen);
    }

    getData() {
        return this.energyDrawflowComponent.getData();
    }

    makeNode(formValue: any, formModalInfo: FormModalInfo) {
        this.energyDrawflowComponent.drawflow_node_add(
            formValue.name,
            formValue.type,
            formValue.inp,
            formValue.out,
            formValue,
            formModalInfo.node.pos_x,
            formModalInfo.node.pos_y,
        );
    }

    updateNode(data: any, nodeId: number, nodeType: string) {
        this.energyDrawflowComponent.drawflow_node_update(
            nodeId,
            nodeType,
            data,
        );
    }

    onNodeFormSubmitted(e: any) { }

    onNodeFormClosed(e: any) {
        this.modalStateService.closeNodeForm();
    }

    flow_updateConnectionInNode(e: {
        connection: any;
        editMode: boolean;
        data: any;
    }) {
        this.energyDrawflowComponent.saveConnectionInNode(
            e.connection,
            e.editMode,
            e.data,
        );
    }

    onFlowFormSubmitted(e: any) { }

    onFlowFormClosed(e: {
        approved: boolean;
        shouldConnectionDelete?: boolean;
        connection?: any;
    }) {
        if (!e.approved && e.shouldConnectionDelete)
            this.energyDrawflowComponent.removeSingleConnection(e.connection);

        this.modalStateService.closeFlowForm();
    }

    toggleFlowForm() {
        this.modalStateService.toggleFlowForm();
    }

    onShowModal_TimeSeries(e: {
        groupName: string;
        controlName: string;
        modes?: ModeOption[];
        type?: InputType;
        numberOnly?: boolean;
        min?: number;
        max?: number;
    }) {
        let currentState!: ModalState;
        const subscription = this.modalStateService.modalState.subscribe(
            (state) => {
                currentState = state;
            },
        );
        subscription.unsubscribe();

        if (currentState.nodeForm) {
            this.modalStateService.toggleNodeForm();
        } else if (currentState.flowForm) {
            this.modalStateService.toggleFlowForm();
        }

        this.modalStateService.openTimeSeries(e);
    }

    onTimeSeriesSubmitted(e: {
        controlName: string;
        data: number | number[] | string;
    }) {
        if (e) {
            let currentState!: ModalState;
            const subscription = this.modalStateService.modalState.subscribe(
                (state) => {
                    currentState = state;
                },
            );
            subscription.unsubscribe();

            if (
                currentState.timeSeries &&
                currentState.timeSeries.groupName === 'transformer'
            ) {
                this.nodeFormModalComponent.setTimeSeriesData(
                    e.controlName,
                    e.data,
                );
            } else if (
                currentState.timeSeries &&
                currentState.timeSeries.groupName === 'flow'
            ) {
                this.flowFormModalComponent.setTimeSeriesData(
                    e.controlName,
                    e.data,
                );
            }
        }
    }

    onTimeSeriesClosed() {
        this.modalStateService.closeTimeSeries();

        let currentState!: ModalState;
        const subscription = this.modalStateService.modalState.subscribe(
            (state) => {
                currentState = state;
            },
        );
        subscription.unsubscribe();

        if (currentState.nodeForm) {
            this.modalStateService.toggleNodeForm();
        } else if (currentState.flowForm) {
            this.modalStateService.toggleFlowForm();
        }
    }

    onCalculatorOpened(e: { action: any; formData: any; }) {
        let currentState!: ModalState;
        const subscription = this.modalStateService.modalState.subscribe(
            (state) => {
                currentState = state;
            },
        );
        subscription.unsubscribe();

        if (currentState.nodeForm) {
            this.modalStateService.toggleNodeForm();
        } else if (currentState.flowForm) {
            this.modalStateService.toggleFlowForm();
        }

        this.modalStateService.openCalculator({
            title: 'EP Costs Calculator',
            action: e.action,
            formData: e.formData,
        });
    }

    onCalculateEpCosts(epCosts: number) {
        let currentState!: ModalState;
        const subscription = this.modalStateService.modalState.subscribe(
            (state) => {
                currentState = state;
            },
        );
        subscription.unsubscribe();

        if (currentState.nodeForm) {
            // this.modalStateService.toggleNodeForm();
            this.nodeFormModalComponent.calculateEpCosts(epCosts);
        } else if (currentState.flowForm) {
            // this.modalStateService.toggleFlowForm();
            this.flowFormModalComponent.calculateEpCosts(epCosts);
        }
    }

    onCalculatorClosed() {
        this.modalStateService.closeCalculator();

        let currentState!: ModalState;
        const subscription = this.modalStateService.modalState.subscribe(
            (state) => {
                currentState = state;
            },
        );
        subscription.unsubscribe();

        if (currentState.nodeForm) {
            this.modalStateService.toggleNodeForm();
        } else if (currentState.flowForm) {
            this.modalStateService.toggleFlowForm();
        }
    }

    showModal_Simulation(scenarioId: number) {
        this.modalStateService.openSimulation({ scenarioId: scenarioId });
    }

    onSimulationClosed() {
        this.modalStateService.closeSimulation();
    }

    onStartSimulation() {
        this.startSimulation.emit();
    }

    onUpdateScenario(e: ScenarioUpdatedModel) {
        this.updateScenario.emit(e);
    }

    onGoToSetupPage() {
        this.goToSetupPage.emit();
    }

    onShowModal_IconPicker(e: {
        action: any;
        icon: { origin: string; name: string; };
    }) {
        this.modalStateService.toggleNodeForm();

        this.modalStateService.openIconPicker({
            iconOrigin: e.icon.origin,
            iconName: e.icon.name,
        });
    }

    submitIcon(icon: IconType) {
        this.nodeFormModalComponent.setIconData(icon);
    }

    onCloseModal_IconPicker() {
        this.modalStateService.closeIconPicker();
        this.modalStateService.toggleNodeForm();
    }

    onUploadData(data: string | null) {
        if (!data) return;

        type DrawflowData = Record<string, DrawflowNode>;

        let isDrawflowNode = (value: unknown): value is DrawflowNode => {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
                return false;
            }

            const n = value as Record<string, any>;

            return (
                typeof n['id'] === 'number' &&
                typeof n['name'] === 'string' &&
                typeof n['class'] === 'string' &&
                typeof n['html'] === 'string' &&
                typeof n['typenode'] === 'boolean' &&
                typeof n['pos_x'] === 'number' &&
                typeof n['pos_y'] === 'number' &&
                n['data'] !== null &&
                typeof n['data'] === 'object' &&
                n['inputs'] !== null &&
                typeof n['inputs'] === 'object' &&
                n['outputs'] !== null &&
                typeof n['outputs'] === 'object'
            );
        };

        let isDrawflowData = (value: unknown): value is DrawflowData => {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
                return false;
            }

            return Object.values(value as Record<string, unknown>).every(
                (node) => isDrawflowNode(node),
            );
        };

        try {
            data = JSON.parse(data);
            if (!isDrawflowData(data)) {
                this.uploadDataComponent.setFormError(
                    true,
                    'Invalid Drawflow JSON structure',
                );
                return;
            }

            this.energyDrawflowComponent.importData(data);
            this.energyDrawflowComponent.saveCurrentDrawflow(data);
            this.uploadDataComponent.closeModal(true);
        } catch (err) {
            console.error('Invalid JSON:', err);
        }
    }

    onUploadDataClosed() {
        this.modalStateService.closeUploadData();
    }

    onShowModal(e: {
        type: any;
        connection: ConnectionInfo | undefined;
        node: DrawflowNode;
        calledByANode: boolean;
    }) {
        this.energyDrawflowComponent.showModalEdit(
            e.type,
            e.connection,
            e.node,
            e.calledByANode,
        );
    }

    onRangeOpened(e: { action: any; formData: any; fieldName: string; data: any; }) {
        this.modalStateService.currentModalState.flowForm
            ? this.modalStateService.toggleFlowForm()
            : this.modalStateService.toggleNodeForm();

        this.modalStateService.openRange({
            title: 'Set Range',
            action: e.action,
            formData: e.formData,
            fieldName: e.fieldName,
            data: e.data
        });
    }

    onSetRange(e: { fieldName: string; min: number; max: number; }) {
        this.modalStateService.currentModalState.flowForm ?
            this.flowFormModalComponent.setRange(e.fieldName, e.min, e.max)
            : this.nodeFormModalComponent.setRange(e.fieldName, e.min, e.max);
    }

    onRangeClosed() {
        this.modalStateService.closeRange();

        this.modalStateService.currentModalState.flowForm
            ? this.modalStateService.toggleFlowForm()
            : this.modalStateService.toggleNodeForm();
    }

    onScenarioConfigurationClosed() {
        this.modalStateService.closeScenarioConfiguration();
    }

    async onRemoveScenario(scenarioId: number) {
        if (
            await this.alertService.confirm(
                `Are you sure delete this scenario?`,
                'Delete',
                undefined,
                undefined,
                'error',
            )
        ) {
            this.loadingService.start();

            this.scenarioService
                .deleteScenario(scenarioId)
                .pipe(finalize(() => this.loadingService.stop()))
                .subscribe({
                    next: (value) => {
                        if (value.success) {
                            this.toastService.success(
                                `The scenario was deleted.`,
                            );

                            this.router.navigate(['/explore']);

                        } else this.toastService.error('An error occured.');
                    },
                    error: (err) => {
                        this.toastService.error(
                            err.error.detail ||
                            'An error occured while deleting scenario.',
                        );
                    },
                });
        }
    }

    ngOnDestroy() {
        this.isFullscreen = false;
        this.contentLayoutService.setScreenFull(this.isFullscreen);
    }
}
