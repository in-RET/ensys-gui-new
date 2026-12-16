import { CommonModule } from '@angular/common';
import {
    AfterViewInit,
    Component,
    ElementRef,
    EventEmitter,
    inject,
    Input,
    OnDestroy,
    Output,
    ViewChild,
} from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { catchError, finalize, map, of } from 'rxjs';
import { ResModel } from '../../../../shared/models/http.model';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { AlertService } from '../../../../shared/services/alert.service';
import { LoadingService } from '../../../../shared/services/loading.service';
import { PublicService } from '../../../../shared/services/public.service';
import { ToastService } from '../../../../shared/services/toast.service';
import {
    ScenarioBaseInfoModel,
    ScenarioModel,
    ScenarioResModel,
    UserModelingSTEP,
} from '../../../scenario/models/scenario.model';
import {
    ScenarioStateModel,
    ScenarioStateService,
} from '../../../scenario/services/scenario-state.service';
import { ScenarioService } from '../../../scenario/services/scenario.service';
import { ProjectModel } from '../../models/project.model';

@Component({
    selector: 'app-project-scenario-item',
    standalone: true,
    imports: [CommonModule, RouterModule, TimeAgoPipe],
    templateUrl: './project-scenario-item.component.html',
    styleUrl: './project-scenario-item.component.scss',
})
export class ProjectScenarioItemComponent implements AfterViewInit, OnDestroy {
    @Input() project!: ProjectModel;
    @Input() scenario!: ScenarioModel;

    @Output() deleteScenario: EventEmitter<any> = new EventEmitter<any>();
    @Output() duplicateScenario: EventEmitter<any> = new EventEmitter<any>();

    @ViewChild('titleWrapper') titleWrapper!: ElementRef<HTMLElement>;
    @ViewChild('titleTrack') titleTrack!: ElementRef<HTMLElement>;
    @ViewChild('titleSequence') titleSequence!: ElementRef<HTMLElement>;
    @ViewChild('titleText') titleText!: ElementRef<HTMLElement>;

    toastService = inject(ToastService);
    alertService = inject(AlertService);
    scenarioService = inject(ScenarioService);
    scenarioStateService = inject(ScenarioStateService);
    router = inject(Router);
    publicService = inject(PublicService);
    loadingService = inject(LoadingService);

    private titleResizeObserver?: ResizeObserver;

    onTitleMouseEnter() {
        this.updateTitleOverflow();
        this.titleWrapper.nativeElement
            .closest('.scenario-item')
            ?.classList.add('is-hovered');
    }

    onTitleMouseLeave() {
        this.titleWrapper.nativeElement
            .closest('.scenario-item')
            ?.classList.remove('is-hovered');
    }

    ngAfterViewInit() {
        this.titleResizeObserver = new ResizeObserver(() =>
            this.updateTitleOverflow(),
        );
        this.titleResizeObserver.observe(this.titleWrapper.nativeElement);
        this.titleResizeObserver.observe(this.titleText.nativeElement);
        this.updateTitleOverflow();
    }

    ngOnDestroy() {
        this.titleResizeObserver?.disconnect();
    }

    private updateTitleOverflow() {
        const wrapper = this.titleWrapper.nativeElement;
        const isOverflowing =
            this.titleText.nativeElement.getBoundingClientRect().width >
            wrapper.clientWidth;

        wrapper
            .closest('.scenario-item')
            ?.classList.toggle('is-overflowing', isOverflowing);
        this.titleTrack.nativeElement.style.setProperty(
            '--title-wrapper-width',
            `${wrapper.clientWidth}px`,
        );
        this.titleTrack.nativeElement.style.setProperty(
            '--title-scroll-distance',
            `-${this.titleSequence.nativeElement.getBoundingClientRect().width}px`,
        );
    }

    loadScenarioData(scenario_id: number, type: UserModelingSTEP) {
        this.loadingService.start();

        this.scenarioService
            .getScenario(scenario_id)
            .pipe(finalize(() => this.loadingService.stop()))
            .subscribe({
                next: (res) => {
                    if (res.success && res.data && res.data.length != 0) {
                        const data: ScenarioResModel = res.data.items[0];
                        const modeling_data: string | null =
                            this.publicService.normalizeString(
                                data.modeling_data,
                            );

                        if (modeling_data)
                            this.scenarioService.saveDrawflow_Storage(
                                JSON.parse(modeling_data),
                            );

                        // save project,scenario - storage
                        const scenarioData: ScenarioBaseInfoModel = {
                            project: this.project,
                            scenario: {
                                id: data.id,
                                name: data.name,
                                sDate: data.start_date,
                                timeStep: 8760,
                                interval: data.interval,
                                simulationYear: data.simulation_year,
                                constraints:
                                    data.constraints &&
                                        typeof data.constraints === 'string'
                                        ? JSON.parse(data.constraints)
                                        : null,
                                modeling_data: modeling_data
                                    ? JSON.parse(modeling_data)
                                    : null,
                                sensitivityAnalysis: data.sensitivityAnalysis,
                            },
                        };
                        this.scenarioService.saveBaseInfo_Storage(scenarioData);

                        // update drawflowData$ state
                        const d: ScenarioStateModel = {
                            project: this.project,
                            scenario: {
                                id: data.id,
                                name: data.name,
                                sDate: data.start_date,
                                timeStep: 8760,
                                interval: data.interval,
                                simulationYear: data.simulation_year,
                                constraints:
                                    data.constraints &&
                                        typeof data.constraints === 'string'
                                        ? JSON.parse(data.constraints)
                                        : null,
                                modeling_data: modeling_data
                                    ? JSON.parse(modeling_data)
                                    : null,
                                sensitivityAnalysis: data.sensitivityAnalysis,
                            },
                        };

                        this.scenarioStateService.setScenarioData(d);

                        if (type == UserModelingSTEP.SCENARIO_SETUP) {
                            this.scenarioService.updateUserModelingState({
                                currentStep: UserModelingSTEP.SCENARIO_SETUP,
                                autoUpdate: true,
                            });
                        } else if (type == UserModelingSTEP.SCENARIO_MODELING) {
                            this.scenarioService.updateUserModelingState({
                                currentStep: UserModelingSTEP.SCENARIO_MODELING,
                                autoUpdate: true,
                            });
                        }

                        this.goToScenario();
                    } else {
                        this.toastService.error(
                            'An error occured while loading scenario data.',
                        );
                    }
                },
                error: (err) => {
                    this.toastService.error(err);
                },
            });
    }

    goToScenario() {
        this.router.navigate(['/scenario']);
    }

    async onDeleteScenario(scenarioId: number) {
        if (
            await this.alertService.confirm(
                `Are you sure delete scenario ${this.scenario.name}?`,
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
                                `Scenario ${this.scenario.name} deleted.`,
                            );
                            this.deleteScenario.emit(scenarioId);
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

    async onDuplicateScenario(scenarioId: number) {
        if (
            await this.alertService.confirm(
                `Are you sure duplicate scenario ${this.scenario.name}?`,
                'Duplicate',
            )
        ) {
            this.loadingService.start();
            this.scenarioService
                .duplicateScenario(scenarioId)
                .pipe(
                    map((res: ResModel<ScenarioResModel>) => {
                        if (res.success) {
                            return res.data.items[0];
                        }
                        throw new Error('Unknown API error');
                    }),
                    catchError((err: any) => {
                        console.error(err);
                        return of({} as ScenarioResModel);
                    }),
                    finalize(() => this.loadingService.stop()),
                )
                .subscribe({
                    next: (value: ScenarioResModel) => {
                        this.toastService.success(
                            `Scenario "${this.scenario.name}" successfully duplicated.`,
                        );

                        this.duplicateScenario.emit({
                            projectId: this.scenario.project_id,
                            scenarioId: scenarioId,
                            newScenario: value,
                        });
                    },
                    error: (err) => {
                        this.toastService.error(
                            err.error.detail ||
                            'An error occured while duplicating scenario.',
                        );
                    },
                });
        }
    }
}
