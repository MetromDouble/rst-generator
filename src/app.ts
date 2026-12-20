import type { Design } from "./Design";
import { deserializeDesign } from "./designSnapshot";
import { getDxfString, getSvgString } from "./exporters";
import { getCadData } from "./export/cadData";
import { getFreeCADMacro } from "./export/freecadMacro";
import {
  getMember,
  getProfileBundle,
  getProfilePlot,
  type MemberKey,
  type ProfilePlot,
  type ProfileView,
} from "./export/profiles";
import { getSolidCraftScript } from "./export/solidcraft";
import { getStlBinary } from "./geometry/stl";
import {
  deriveAccessories,
  getAccessoryIssues,
} from "./geometry/accessories";
import type { AssemblyModel } from "./geometry/parts";
import type { PartModel } from "./geometry/mesh";
import {
  createDefaultForm,
  type GeneratorForm,
} from "./parameters";
import {
  applyTranslations,
  downloadBytes,
  downloadText,
  escapeHtml,
  fmt,
  qs,
  qsa,
} from "./ui/dom";
import {
  FIELD_GROUPS,
  findFieldDef,
  type FieldDef,
  type NumberFieldDef,
  type SelectFieldDef,
} from "./ui/fieldDefs";
import { loadLanguage, saveLanguage, t, type Lang } from "./ui/i18n";
import { localizeMessage } from "./ui/messages";
import { ProfilePlotter } from "./ui/profilePlotter";
import {
  Viewer3D,
  type SectionAxis,
  type SectionState,
} from "./ui/viewer3d";
import { buildZip } from "./export/zip";
import {
  SLOT_COUNT,
  deleteSlot,
  loadAutoSave,
  loadSlots,
  sanitizeForm,
  saveAutoSave,
  saveSlot,
  storageAvailable,
  type StoredSlot,
} from "./ui/storage";
import type { GeometryResponse } from "./worker/protocol";

type ChangeCategory = "design" | "profiles" | "mesh" | "accessories";
type ActiveTab = "assembly" | "profiles";

const categoryForPath = (path: string): ChangeCategory => {
  if (path.startsWith("profiles.")) return "profiles";
  if (path.startsWith("mesh.")) return "mesh";
  if (path.startsWith("accessories.")) return "accessories";
  return "design";
};

const getAtPath = (object: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((current, key) => {
    if (current && typeof current === "object") {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, object);

const setAtPath = (object: unknown, path: string, value: unknown) => {
  const keys = path.split(".");
  let current = object as Record<string, unknown>;
  for (let i = 0; i < keys.length - 1; i++) {
    current = current[keys[i]] as Record<string, unknown>;
  }
  current[keys[keys.length - 1]] = value;
};

interface FieldBinding {
  def: FieldDef;
  input: HTMLInputElement | HTMLSelectElement;
  wrapper: HTMLElement;
  wasAuto: boolean;
}

interface AppElements {
  tabAssembly: HTMLButtonElement;
  tabProfiles: HTMLButtonElement;
  paneAssembly: HTMLElement;
  paneProfiles: HTMLElement;
  viewerHost: HTMLElement;
  viewerEmpty: HTMLElement;
  viewerEmptyText: HTMLElement;
  viewerBusy: HTMLElement;
  viewerStale: HTMLElement;
  viewerError: HTMLElement;
  viewerErrorText: HTMLElement;
  viewerStats: HTMLElement;
  emptyBuild: HTMLButtonElement;
  staleBuild: HTMLButtonElement;
  resetView: HTMLButtonElement;
  partsTree: HTMLDetailsElement;
  partsTreeList: HTMLElement;
  showAllParts: HTMLButtonElement;
  hideAllParts: HTMLButtonElement;
  sectionCard: HTMLElement;
  sectionEnabled: HTMLInputElement;
  sectionFill: HTMLInputElement;
  sectionInvert: HTMLInputElement;
  sectionAxisButtons: HTMLButtonElement[];
  sectionOffsetRange: HTMLInputElement;
  sectionOffsetNumber: HTMLInputElement;
  smoothShading: HTMLInputElement;
  fieldGroups: HTMLElement;
  statusCard: HTMLElement;
  buildButton: HTMLButtonElement;
  resetButton: HTMLButtonElement;
  autosaveStatus: HTMLElement;
  autosaveDot: HTMLElement;
  slotSelect: HTMLSelectElement;
  slotMeta: HTMLElement;
  slotSave: HTMLButtonElement;
  slotLoad: HTMLButtonElement;
  slotDelete: HTMLButtonElement;
  exportStlAssembly: HTMLButtonElement;
  exportStlAll: HTMLButtonElement;
  exportFreecad: HTMLButtonElement;
  exportSolidcraft: HTMLButtonElement;
  exportProfileAll: HTMLButtonElement;
  exportModelHint: HTMLElement;
  languageButtons: HTMLButtonElement[];
  memberButtons: HTMLButtonElement[];
  viewButtons: HTMLButtonElement[];
  rawEnvelopeWrap: HTMLElement;
  rawEnvelope: HTMLInputElement;
  profileCanvas: HTMLCanvasElement;
  profileStats: HTMLElement;
  exportCurrentSvg: HTMLButtonElement;
  exportCurrentDxf: HTMLButtonElement;
  exportAllProfiles: HTMLButtonElement;
  toast: HTMLElement;
}

/**
 * Application shell and state machine.  Geometry stays in the worker; this
 * class owns forms, cadence, viewer/plot state and file generation.
 */
export class App {
  private readonly root: HTMLElement;
  private lang: Lang;
  private form: GeneratorForm = createDefaultForm();
  private readonly els: AppElements;
  private readonly worker: Worker;
  private readonly viewer: Viewer3D;
  private readonly plotter: ProfilePlotter;
  private readonly bindings = new Map<string, FieldBinding>();
  private readonly autoCheckboxes = new Map<string, HTMLInputElement>();

  private design: Design | null = null;
  private designPending = false;
  private designError: string | null = null;
  private designProblems: string[] = [];
  private designWarnings: string[] = [];
  private accessoryIssues: string[] = [];
  private designTimer: number | null = null;
  private activeDesignRequestId: number | null = null;

  private assembly: AssemblyModel | null = null;
  private assemblyPending = false;
  private assemblyError: string | null = null;
  private assemblyStale = true;
  private activeAssemblyRequestId: number | null = null;
  private assemblyBuildRevision = 0;
  private modelRevision = 0;
  private initialAutoBuildDone = false;

  private profileMember: MemberKey = "roller";
  private profileView: ProfileView = "axial";
  private showRawEnvelope = true;
  private profilePlot: ProfilePlot | null = null;
  private hiddenParts = new Set<string>();

  private sectionEnabled = false;
  private sectionAxis: SectionAxis = "z";
  private sectionFill = true;
  private sectionInvert = false;
  private smoothShading = true;
  private sectionOffsets: Record<SectionAxis, number | null> = {
    x: null,
    y: null,
    z: null,
  };

  private requestCounter = 0;
  private toastTimer: number | null = null;
  private invalidFields = new Set<string>();
  private autoSaveTimer: number | null = null;
  private storageAvailable = true;
  private savedSlots: Array<StoredSlot | null> = [];
  private selectedSlot = 0;
  private lastAutoSaveAt = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.lang = loadLanguage();
    this.root.innerHTML = this.shellHtml();
    this.els = this.collectElements();
    this.bindShellEvents();
    this.bindFields();
    applyTranslations(this.root, this.lang);
    this.applyDocumentLanguage();

    this.plotter = new ProfilePlotter(this.els.profileCanvas);
    this.viewer = new Viewer3D(this.els.viewerHost);
    this.storageAvailable = storageAvailable();
    if (this.storageAvailable) {
      const auto = loadAutoSave();
      if (auto) {
        this.form = auto.form;
        this.smoothShading = auto.view.smoothShading;
        this.lastAutoSaveAt = auto.savedAt;
      }
      this.savedSlots = loadSlots();
    } else {
      this.savedSlots = Array.from({ length: SLOT_COUNT }, () => null);
    }
    this.viewer.setSmoothShading(this.smoothShading);
    this.els.smoothShading.checked = this.smoothShading;
    this.worker = new Worker(
      new URL("./worker/geometry.worker.ts", import.meta.url),
      { type: "module" },
    );
    this.worker.onmessage = (event: MessageEvent<GeometryResponse>) =>
      this.onWorkerMessage(event.data);
    this.worker.onerror = (event) => {
      this.designPending = false;
      this.assemblyPending = false;
      this.designError = event.message || "worker error";
      this.updateStatusCard();
      this.updateActionStates();
      this.updateViewerChrome();
    };

    this.els.partsTree.open = window.innerWidth >= 861;
    this.syncAllFields();
    this.setActiveTab("assembly");
    this.updateLanguageButtons();
    this.updateProfileControls();
    this.updateProfileView();
    this.renderPartTree();
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    this.scheduleDesignCompute(0);
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    this.updateStorageUi();

    window.addEventListener("beforeunload", () => {
      this.flushAutoSave();
      this.worker.terminate();
      this.viewer.dispose();
    });
  }

  private collectElements(): AppElements {
    const $ = <T extends Element>(selector: string) =>
      qs<T>(this.root, selector);
    return {
      tabAssembly: $("#tabAssembly"),
      tabProfiles: $("#tabProfiles"),
      paneAssembly: $("#paneAssembly"),
      paneProfiles: $("#paneProfiles"),
      viewerHost: $("#viewerHost"),
      viewerEmpty: $("#viewerEmpty"),
      viewerEmptyText: $("#viewerEmptyText"),
      viewerBusy: $("#viewerBusy"),
      viewerStale: $("#viewerStale"),
      viewerError: $("#viewerError"),
      viewerErrorText: $("#viewerErrorText"),
      viewerStats: $("#viewerStats"),
      emptyBuild: $("#emptyBuild"),
      staleBuild: $("#staleBuild"),
      resetView: $("#resetView"),
      partsTree: $("#partsTree"),
      partsTreeList: $("#partsTreeList"),
      showAllParts: $("#showAllParts"),
      hideAllParts: $("#hideAllParts"),
      sectionCard: $("#sectionCard"),
      sectionEnabled: $("#sectionEnabled"),
      sectionFill: $("#sectionFill"),
      sectionInvert: $("#sectionInvert"),
      sectionAxisButtons: qsa<HTMLButtonElement>(
        this.root,
        "#sectionAxes [data-axis]",
      ),
      sectionOffsetRange: $("#sectionOffsetRange"),
      sectionOffsetNumber: $("#sectionOffsetNumber"),
      smoothShading: $("#smoothShading"),
      fieldGroups: $("#fieldGroups"),
      statusCard: $("#statusCard"),
      buildButton: $("#build3d"),
      resetButton: $("#resetForm"),
      autosaveStatus: $("#autosaveStatus"),
      autosaveDot: $("#autosaveDot"),
      slotSelect: $("#slotSelect"),
      slotMeta: $("#slotMeta"),
      slotSave: $("#slotSave"),
      slotLoad: $("#slotLoad"),
      slotDelete: $("#slotDelete"),
      exportStlAssembly: $("#exportStlAssembly"),
      exportStlAll: $("#exportStlAll"),
      exportFreecad: $("#exportFreecad"),
      exportSolidcraft: $("#exportSolidcraft"),
      exportProfileAll: $("#exportProfileAll"),
      exportModelHint: $("#exportModelHint"),
      languageButtons: qsa<HTMLButtonElement>(this.root, "[data-lang]"),
      memberButtons: qsa<HTMLButtonElement>(
        this.root,
        "#memberTabs [data-member]",
      ),
      viewButtons: qsa<HTMLButtonElement>(this.root, "#viewTabs [data-view]"),
      rawEnvelopeWrap: $("#rawEnvelopeWrap"),
      rawEnvelope: $("#rawEnvelope"),
      profileCanvas: $("#profileCanvas"),
      profileStats: $("#profileStats"),
      exportCurrentSvg: $("#exportCurrentSvg"),
      exportCurrentDxf: $("#exportCurrentDxf"),
      exportAllProfiles: $("#exportAllProfiles"),
      toast: $("#toast"),
    };
  }

  private shellHtml(): string {
    const lang = this.lang;
    return `
<div class="app-shell">
  <main class="stage">
    <div class="stage-tabs" role="tablist" aria-label="${escapeHtml(t(lang, "stage.tabs.aria"))}" data-i18n-aria-label="stage.tabs.aria">
      <button class="stage-tab is-active" id="tabAssembly" data-tab="assembly" role="tab" aria-selected="true" data-i18n="tab.assembly">${escapeHtml(t(lang, "tab.assembly"))}</button>
      <button class="stage-tab" id="tabProfiles" data-tab="profiles" role="tab" aria-selected="false" data-i18n="tab.profiles">${escapeHtml(t(lang, "tab.profiles"))}</button>
    </div>

    <section class="stage-pane viewer-pane" id="paneAssembly" role="tabpanel">
      <div class="viewer-host" id="viewerHost"></div>

      <div class="viewer-empty" id="viewerEmpty">
        <h2 data-i18n="viewer.emptyTitle">${escapeHtml(t(lang, "viewer.emptyTitle"))}</h2>
        <p id="viewerEmptyText">${escapeHtml(t(lang, "viewer.emptyText"))}</p>
        <button class="primary" id="emptyBuild" data-i18n="viewer.emptyButton">${escapeHtml(t(lang, "viewer.emptyButton"))}</button>
      </div>

      <div class="viewer-busy" id="viewerBusy" hidden>
        <span class="spinner" aria-hidden="true"></span>
        <span data-i18n="viewer.busy">${escapeHtml(t(lang, "viewer.busy"))}</span>
      </div>

      <div class="viewer-banner is-stale" id="viewerStale" hidden>
        <span data-i18n="viewer.stale">${escapeHtml(t(lang, "viewer.stale"))}</span>
        <button id="staleBuild" data-i18n="common.rebuild3d">${escapeHtml(t(lang, "common.rebuild3d"))}</button>
      </div>

      <div class="viewer-banner is-error" id="viewerError" hidden>
        <span id="viewerErrorText"></span>
      </div>

      <details class="viewer-card viewer-tree" id="partsTree" hidden open>
        <summary data-i18n="viewer.treeTitle">${escapeHtml(t(lang, "viewer.treeTitle"))}</summary>
        <div class="tree-actions">
          <button id="showAllParts" data-i18n="common.showAll">${escapeHtml(t(lang, "common.showAll"))}</button>
          <button id="hideAllParts" data-i18n="common.hideAll">${escapeHtml(t(lang, "common.hideAll"))}</button>
        </div>
        <div class="tree-list" id="partsTreeList"></div>
      </details>

      <div class="viewer-card viewer-section" id="sectionCard" hidden>
        <div class="viewer-section-head">
          <h2 data-i18n="viewer.sectionTitle">${escapeHtml(t(lang, "viewer.sectionTitle"))}</h2>
          <label class="checkbox">
            <input type="checkbox" id="sectionEnabled">
            <span data-i18n="viewer.sectionEnable">${escapeHtml(t(lang, "viewer.sectionEnable"))}</span>
          </label>
        </div>
        <div class="segmented" id="sectionAxes" role="group" aria-label="${escapeHtml(t(lang, "viewer.sectionPlane"))}" data-i18n-aria-label="viewer.sectionPlane">
          <button data-axis="x">X</button>
          <button data-axis="y">Y</button>
          <button data-axis="z" class="is-active">Z</button>
        </div>
        <label class="range-row">
          <span data-i18n="viewer.sectionOffset">${escapeHtml(t(lang, "viewer.sectionOffset"))}</span>
          <input type="range" id="sectionOffsetRange" step="0.1">
          <input type="number" id="sectionOffsetNumber" step="0.1" inputmode="decimal" autocomplete="off">
        </label>
        <div class="section-options">
          <label class="checkbox">
            <input type="checkbox" id="sectionFill" checked>
            <span data-i18n="viewer.sectionFill">${escapeHtml(t(lang, "viewer.sectionFill"))}</span>
          </label>
          <label class="checkbox">
            <input type="checkbox" id="sectionInvert">
            <span data-i18n="viewer.sectionInvert">${escapeHtml(t(lang, "viewer.sectionInvert"))}</span>
          </label>
        </div>
        <div class="viewer-display-options">
          <label class="checkbox" title="${escapeHtml(t(lang, "help.viewer.smoothShading"))}" data-i18n-title="help.viewer.smoothShading">
            <input type="checkbox" id="smoothShading" checked>
            <span data-i18n="viewer.smoothShading">${escapeHtml(t(lang, "viewer.smoothShading"))}</span>
          </label>
        </div>
      </div>

      <div class="viewer-corner">
        <button id="resetView" data-i18n="common.resetView">${escapeHtml(t(lang, "common.resetView"))}</button>
        <span id="viewerStats"></span>
      </div>
      <div class="viewer-hint" data-i18n="viewer.hint">${escapeHtml(t(lang, "viewer.hint"))}</div>
    </section>

    <section class="stage-pane profiles-pane" id="paneProfiles" role="tabpanel" hidden>
      <div class="profile-toolbar">
        <div class="segmented" id="memberTabs" role="group">
          <button data-member="roller" class="is-active" data-i18n="profile.member.roller">${escapeHtml(t(lang, "profile.member.roller"))}</button>
          <button data-member="screw" data-i18n="profile.member.screw">${escapeHtml(t(lang, "profile.member.screw"))}</button>
          <button data-member="nut" data-i18n="profile.member.nut">${escapeHtml(t(lang, "profile.member.nut"))}</button>
        </div>
        <div class="segmented" id="viewTabs" role="group">
          <button data-view="axial" class="is-active" data-i18n="profile.view.axial">${escapeHtml(t(lang, "profile.view.axial"))}</button>
          <button data-view="transverse" data-i18n="profile.view.transverse">${escapeHtml(t(lang, "profile.view.transverse"))}</button>
          <button data-view="coil" data-i18n="profile.view.coil">${escapeHtml(t(lang, "profile.view.coil"))}</button>
        </div>
        <label class="checkbox envelope-toggle" id="rawEnvelopeWrap" hidden>
          <input type="checkbox" id="rawEnvelope" checked>
          <span data-i18n="profile.rawEnvelope">${escapeHtml(t(lang, "profile.rawEnvelope"))}</span>
        </label>
        <div class="profile-actions">
          <button id="exportCurrentSvg" data-i18n="profile.exportSvg">${escapeHtml(t(lang, "profile.exportSvg"))}</button>
          <button id="exportCurrentDxf" data-i18n="profile.exportDxf">${escapeHtml(t(lang, "profile.exportDxf"))}</button>
          <button id="exportAllProfiles" data-i18n="profile.exportAll">${escapeHtml(t(lang, "profile.exportAll"))}</button>
        </div>
      </div>
      <div class="profile-stats" id="profileStats">
        ${this.metricHtml("starts", "profile.stats.starts")}
        ${this.metricHtml("lead", "profile.stats.lead")}
        ${this.metricHtml("helix", "profile.stats.helix")}
        ${this.metricHtml("normalPitch", "profile.stats.normalPitch")}
        ${this.metricHtml("meanRadius", "profile.stats.meanRadius")}
        ${this.metricHtml("amplitude", "profile.stats.amplitude")}
        ${this.metricHtml("profileType", "profile.stats.profileType")}
        ${this.metricHtml("rms", "profile.stats.rms")}
      </div>
      <div class="plot-wrap"><canvas id="profileCanvas"></canvas></div>
      <div class="plot-hint" data-i18n="profile.hint">${escapeHtml(t(lang, "profile.hint"))}</div>
    </section>
  </main>

  <aside class="panel" aria-label="${escapeHtml(t(lang, "panel.aria"))}" data-i18n-aria-label="panel.aria">
    <header class="brand">
      <div>
        <h1 data-i18n="app.title">${escapeHtml(t(lang, "app.title"))}</h1>
        <p data-i18n="app.subtitle">${escapeHtml(t(lang, "app.subtitle"))}</p>
      </div>
      <div class="language" role="group" aria-label="${escapeHtml(t(lang, "language.aria"))}" data-i18n-aria-label="language.aria">
        <button data-lang="ru">RU</button>
        <button data-lang="en">EN</button>
      </div>
    </header>
    <div class="panel-body">
      <div class="status-card" id="statusCard"></div>
      <div class="build-row">
        <button class="primary build-button" id="build3d"></button>
        <button class="secondary" id="resetForm" data-i18n="common.reset">${escapeHtml(t(lang, "common.reset"))}</button>
      </div>
      <details class="group storage-group" id="storageGroup" open>
        <summary data-i18n="group.storage">${escapeHtml(t(lang, "group.storage"))}</summary>
        <div class="storage-body">
          <div class="autosave-line">
            <span class="autosave-dot" id="autosaveDot" aria-hidden="true"></span>
            <span id="autosaveStatus" data-i18n="storage.autoReady">${escapeHtml(t(lang, "storage.autoReady"))}</span>
          </div>
          <div class="slot-row">
            <label for="slotSelect" data-i18n="storage.slotLabel">${escapeHtml(t(lang, "storage.slotLabel"))}</label>
            <select id="slotSelect"></select>
          </div>
          <div class="slot-meta" id="slotMeta"></div>
          <div class="slot-actions">
            <button id="slotSave" data-i18n="storage.save">${escapeHtml(t(lang, "storage.save"))}</button>
            <button id="slotLoad" data-i18n="storage.load">${escapeHtml(t(lang, "storage.load"))}</button>
            <button id="slotDelete" data-i18n="storage.delete">${escapeHtml(t(lang, "storage.delete"))}</button>
          </div>
          <p class="storage-hint" data-i18n="storage.hint">${escapeHtml(t(lang, "storage.hint"))}</p>
        </div>
      </details>
      <div id="fieldGroups">${this.fieldGroupsHtml()}</div>
      <details class="group export-group" id="exportGroup" open>
        <summary data-i18n="group.export">${escapeHtml(t(lang, "group.export"))}</summary>
        <div class="export-body">
          <div class="export-block">
            <h3 data-i18n="export.profiles">${escapeHtml(t(lang, "export.profiles"))}</h3>
            <button id="exportProfileAll" data-i18n="profile.exportAll">${escapeHtml(t(lang, "profile.exportAll"))}</button>
          </div>
          <div class="export-block">
            <h3 data-i18n="export.models">${escapeHtml(t(lang, "export.models"))}</h3>
            <button id="exportStlAssembly" data-i18n="export.stlAssembly">${escapeHtml(t(lang, "export.stlAssembly"))}</button>
            <button id="exportStlAll" data-i18n="export.stlAll">${escapeHtml(t(lang, "export.stlAll"))}</button>
            <button id="exportFreecad" data-i18n="export.freecad" data-i18n-title="export.freecadHint">${escapeHtml(t(lang, "export.freecad"))}</button>
            <button id="exportSolidcraft" data-i18n="export.solidcraft" data-i18n-title="export.solidcraftHint">${escapeHtml(t(lang, "export.solidcraft"))}</button>
            <p class="export-hint" id="exportModelHint" hidden></p>
          </div>
          <details class="help">
            <summary data-i18n="export.helpTitle">${escapeHtml(t(lang, "export.helpTitle"))}</summary>
            <p data-i18n="export.freecadInstructions">${escapeHtml(t(lang, "export.freecadInstructions"))}</p>
            <p data-i18n="export.solidcraftInstructions">${escapeHtml(t(lang, "export.solidcraftInstructions"))}</p>
          </details>
        </div>
      </details>
    </div>
  </aside>
</div>
<div class="toast" id="toast" role="status" hidden></div>`;
  }

  private metricHtml(metric: string, labelKey: string): string {
    return `<div class="metric"><span class="metric-label" data-i18n="${labelKey}">${escapeHtml(
      t(this.lang, labelKey),
    )}</span><span class="metric-value" data-metric="${metric}">—</span></div>`;
  }

  private fieldGroupsHtml(): string {
    return FIELD_GROUPS.map((group) => {
      const subgroups = group.subgroups
        .map((subgroup) => {
          const heading = subgroup.titleKey
            ? `<h3 class="subgroup-title" data-i18n="${subgroup.titleKey}">${escapeHtml(t(this.lang, subgroup.titleKey))}</h3>`
            : "";
          return `<div class="subgroup">${heading}<div class="fields-grid">${subgroup.fields
            .map((field) => this.fieldHtml(field))
            .join("")}</div></div>`;
        })
        .join("");
      return `<details class="group" data-group="${group.id}" ${group.open ? "open" : ""}>
        <summary data-i18n="${group.titleKey}">${escapeHtml(t(this.lang, group.titleKey))}</summary>
        ${subgroups}
      </details>`;
    }).join("");
  }

  private fieldHtml(def: FieldDef): string {
    const id = `field-${def.path.replaceAll(".", "-")}`;
    if (def.kind === "checkbox") {
      const help = def.helpKey
        ? ` title="${escapeHtml(t(this.lang, def.helpKey))}" data-i18n-title="${def.helpKey}"`
        : "";
      return `<div class="field field-checkbox" data-field="${def.path}">
        <label class="checkbox field-checkbox-label" for="${id}"${help}>
          <input type="checkbox" id="${id}" data-field-path="${def.path}">
          <span data-i18n="${def.labelKey}">${escapeHtml(t(this.lang, def.labelKey))}</span>
        </label>
        <span class="field-error" data-error-for="${def.path}" hidden></span>
      </div>`;
    }
    const auto = def.autoFlagPath
      ? `<label class="auto-toggle"><input type="checkbox" data-auto-flag="${def.autoFlagPath}"><span data-i18n="common.auto">${escapeHtml(t(this.lang, "common.auto"))}</span></label>`
      : "";
    const help = def.helpKey
      ? ` title="${escapeHtml(t(this.lang, def.helpKey))}" data-i18n-title="${def.helpKey}"`
      : "";
    const label = `<label class="field-label" for="${id}" data-i18n="${def.labelKey}"${help}>${escapeHtml(t(this.lang, def.labelKey))}</label>`;
    let control: string;
    if (def.kind === "number") {
      const step = def.integer ? "1" : "any";
      control = `<div class="input-wrap"><input type="number" id="${id}" data-field-path="${def.path}" min="${def.min}" max="${def.max}" step="${step}" inputmode="decimal" autocomplete="off">${
        def.unitKey
          ? `<span class="unit" data-i18n="${def.unitKey}">${escapeHtml(t(this.lang, def.unitKey))}</span>`
          : ""
      }</div>`;
    } else {
      const options = def.options
        .map(
          (option) =>
            `<option value="${option.value}" data-i18n="${option.labelKey}">${escapeHtml(t(this.lang, option.labelKey))}</option>`,
        )
        .join("");
      control = `<div class="input-wrap"><select id="${id}" data-field-path="${def.path}">${options}</select></div>`;
    }
    const classes = [
      "field",
      def.autoFlagPath ? "has-auto" : "",
      def.kind === "number" && def.unitKey ? "has-unit" : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `<div class="${classes}" data-field="${def.path}">
      <div class="field-head">${label}${auto}</div>
      ${control}
      <span class="field-error" data-error-for="${def.path}" hidden></span>
    </div>`;
  }

  private bindFields() {
    for (const input of qsa<HTMLInputElement | HTMLSelectElement>(
      this.els.fieldGroups,
      "[data-field-path]",
    )) {
      const path = input.dataset.fieldPath;
      if (!path) continue;
      const def = findFieldDef(path);
      if (!def) continue;
      const wrapper = input.closest<HTMLElement>(".field");
      if (!wrapper) continue;
      const binding: FieldBinding = {
        def,
        input,
        wrapper,
        wasAuto: false,
      };
      this.bindings.set(path, binding);
      if (def.kind === "checkbox") {
        (input as HTMLInputElement).addEventListener("change", () => {
          if (input.disabled) return;
          this.applyCheckbox(binding);
        });
      } else if (def.kind === "select") {
        input.addEventListener("change", () => {
          if (input.disabled) return;
          this.applySelect(binding);
        });
      } else {
        input.addEventListener("input", () => {
          if (input.disabled) return;
          this.applyNumber(binding);
        });
        input.addEventListener("blur", () => {
          if (input.disabled) return;
          if ((input as HTMLInputElement).value.trim() === "") {
            const restored = String(getAtPath(this.form, def.path) ?? "");
            (input as HTMLInputElement).value = restored;
            this.invalidFields.delete(def.path);
            this.setFieldError(binding, null);
            this.afterValidationOnly();
          }
        });
      }
    }

    for (const checkbox of qsa<HTMLInputElement>(
      this.els.fieldGroups,
      "[data-auto-flag]",
    )) {
      const path = checkbox.dataset.autoFlag;
      if (!path) continue;
      this.autoCheckboxes.set(path, checkbox);
      checkbox.addEventListener("change", () =>
        this.handleAutoToggle(path, checkbox.checked),
      );
    }
  }

  private validateNumber(binding: FieldBinding): string | null {
    if (binding.def.kind !== "number") return null;
    const def = binding.def;
    const input = binding.input as HTMLInputElement;
    if (input.value.trim() === "") return t(this.lang, "fieldError.required");
    const value = input.valueAsNumber;
    if (!Number.isFinite(value))
      return t(
        this.lang,
        def.integer ? "fieldError.integer" : "fieldError.number",
        { min: def.min, max: def.max },
      );
    if (
      (def.integer && !Number.isInteger(value)) ||
      value < def.min ||
      value > def.max
    ) {
      return t(
        this.lang,
        def.integer ? "fieldError.integer" : "fieldError.number",
        { min: def.min, max: def.max },
      );
    }
    return null;
  }

  private setFieldError(binding: FieldBinding, message: string | null) {
    const error = binding.wrapper.querySelector<HTMLElement>(".field-error");
    binding.wrapper.classList.toggle("has-error", Boolean(message));
    binding.input.setAttribute("aria-invalid", message ? "true" : "false");
    if (error) {
      error.textContent = message ?? "";
      error.hidden = !message;
    }
  }

  private applyNumber(binding: FieldBinding) {
    if (binding.def.kind !== "number") return;
    const def = binding.def;
    const input = binding.input as HTMLInputElement;
    const error = this.validateNumber(binding);
    if (error) {
      this.invalidFields.add(def.path);
      this.setFieldError(binding, error);
      this.afterValidationOnly();
      return;
    }
    this.invalidFields.delete(def.path);
    this.setFieldError(binding, null);
    const value = input.valueAsNumber;
    const previous = getAtPath(this.form, def.path);
    if (previous !== value) {
      setAtPath(this.form, def.path, value);
      this.syncAutoFields();
      this.handleFormChange(categoryForPath(def.path));
    } else {
      this.afterValidationOnly();
    }
  }

  private applySelect(binding: FieldBinding) {
    if (binding.def.kind !== "select") return;
    const def = binding.def;
    const input = binding.input as HTMLSelectElement;
    const previous = getAtPath(this.form, def.path);
    if (previous !== input.value) {
      setAtPath(this.form, def.path, input.value);
      this.syncAutoFields();
      this.handleFormChange(categoryForPath(def.path));
    }
  }

  private applyCheckbox(binding: FieldBinding) {
    if (binding.def.kind !== "checkbox") return;
    const def = binding.def;
    const input = binding.input as HTMLInputElement;
    const previous = getAtPath(this.form, def.path);
    if (previous !== input.checked) {
      setAtPath(this.form, def.path, input.checked);
      this.handleFormChange(categoryForPath(def.path));
    }
  }

  private handleAutoToggle(flagPath: string, checked: boolean) {
    const affected = [...this.bindings.values()].filter(
      (
        binding,
      ): binding is FieldBinding & {
        def: NumberFieldDef | SelectFieldDef;
      } =>
        binding.def.kind !== "checkbox" &&
        binding.def.autoFlagPath === flagPath,
    );
    const resolved = affected.map((binding) => ({
      binding,
      value: binding.def.autoResolve?.(this.form),
    }));
    setAtPath(this.form, flagPath, checked);
    if (!checked) {
      for (const { binding, value } of resolved) {
        if (value !== undefined) setAtPath(this.form, binding.def.path, value);
      }
    }
    for (const binding of affected) {
      this.invalidFields.delete(binding.def.path);
      this.setFieldError(binding, null);
    }
    this.syncAutoFields();
    this.handleFormChange("design");
  }

  private syncAutoFields() {
    for (const binding of this.bindings.values()) {
      const def = binding.def;
      if (def.kind === "checkbox") continue;
      if (!def.autoFlagPath) continue;
      const auto = Boolean(getAtPath(this.form, def.autoFlagPath));
      if (auto) {
        const value = def.autoResolve?.(this.form);
        binding.input.value =
          value === undefined ? "" : String(value);
        binding.input.disabled = true;
        binding.wrapper.classList.add("is-auto");
        binding.wasAuto = true;
        this.invalidFields.delete(def.path);
        this.setFieldError(binding, null);
      } else {
        if (binding.wasAuto) {
          binding.input.value = String(getAtPath(this.form, def.path) ?? "");
        }
        binding.input.disabled = false;
        binding.wrapper.classList.remove("is-auto");
        binding.wasAuto = false;
      }
    }
  }

  private syncAllFields() {
    for (const [path, binding] of this.bindings) {
      const value = getAtPath(this.form, path);
      if (binding.def.kind === "checkbox") {
        (binding.input as HTMLInputElement).checked = Boolean(value);
      } else {
        binding.input.value = value === undefined ? "" : String(value);
      }
      binding.input.disabled = false;
      binding.wrapper.classList.remove("is-auto");
      binding.wasAuto = false;
      binding.wrapper.classList.remove("has-error");
      binding.input.setAttribute("aria-invalid", "false");
      const error = binding.wrapper.querySelector<HTMLElement>(".field-error");
      if (error) {
        error.textContent = "";
        error.hidden = true;
      }
    }
    for (const [path, checkbox] of this.autoCheckboxes) {
      checkbox.checked = Boolean(getAtPath(this.form, path));
    }
    this.invalidFields.clear();
    this.syncAutoFields();
  }

  private afterValidationOnly() {
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
  }

  private refreshFieldErrors() {
    for (const [path, binding] of this.bindings) {
      if (this.invalidFields.has(path)) {
        const error = this.validateNumber(binding);
        this.setFieldError(binding, error ?? t(this.lang, "fieldError.number"));
      } else {
        this.setFieldError(binding, null);
      }
    }
  }

  private handleFormChange(category: ChangeCategory) {
    if (category === "design") {
      this.touchModel();
      this.scheduleDesignCompute(240);
    } else if (category === "mesh") {
      this.touchModel();
    } else if (category === "accessories") {
      this.touchModel();
      // Accessories now affect the design itself: gear inclusion and the gear
      // scheme decide whether the screw-gear checks run at all.
      this.scheduleDesignCompute(240);
      this.refreshAccessoryIssues();
    } else {
      this.updateProfileView();
    }
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    this.scheduleAutoSave();
  }

  private touchModel() {
    this.modelRevision++;
    if (this.assembly) this.assemblyStale = true;
    this.assemblyError = null;
  }

  private scheduleDesignCompute(delay: number) {
    if (this.designTimer !== null) {
      window.clearTimeout(this.designTimer);
      this.designTimer = null;
    }
    this.activeDesignRequestId = null;
    this.designPending = true;
    this.designError = null;
    this.designTimer = window.setTimeout(() => {
      this.designTimer = null;
      const id = ++this.requestCounter;
      this.activeDesignRequestId = id;
      this.worker.postMessage({ type: "design", id, form: this.form });
    }, delay);
  }

  private onWorkerMessage(message: GeometryResponse) {
    if (message.type === "design") {
      if (message.id !== this.activeDesignRequestId) return;
      this.activeDesignRequestId = null;
      this.designPending = false;
      if (!message.ok) {
        this.design = null;
        this.designProblems = [];
        this.designWarnings = [];
        this.accessoryIssues = [];
        this.designError = message.error;
        this.profilePlot = null;
        this.plotter.setLanguage(this.lang);
        this.plotter.clear(this.lang);
        this.updateStatusCard();
        this.updateActionStates();
        this.updateViewerChrome();
        this.updateProfileStats();
        this.updateProfileControls();
        return;
      }
      this.designError = null;
      this.design = deserializeDesign(message.snapshot);
      this.designProblems = this.design.check();
      this.designWarnings = [...this.design.warnings];
      this.accessoryIssues = getAccessoryIssues(
        this.design,
        this.form.accessories,
      );
      if (!this.initialAutoBuildDone) {
        this.initialAutoBuildDone = true;
        if (this.canBuildAssembly()) this.buildAssembly();
      }
      this.updateProfileView();
      this.updateStatusCard();
      this.updateActionStates();
      this.updateViewerChrome();
      return;
    }

    if (message.id !== this.activeAssemblyRequestId) return;
    this.activeAssemblyRequestId = null;
    this.assemblyPending = false;
    if (!message.ok) {
      this.assemblyError = message.error;
      this.updateStatusCard();
      this.updateActionStates();
      this.updateViewerChrome();
      return;
    }
    this.assemblyError = null;
    this.assembly = message.model;
    this.assemblyStale = this.assemblyBuildRevision !== this.modelRevision;
    const ids = new Set(message.model.parts.map((part) => part.id));
    this.hiddenParts = new Set(
      [...this.hiddenParts].filter((id) => ids.has(id)),
    );
    this.viewer.setAssembly(message.model);
    for (const id of this.hiddenParts) {
      this.viewer.setVisibility(id, false);
    }
    this.sectionOffsets = { x: null, y: null, z: null };
    this.ensureSectionOffset();
    this.applySection();
    this.syncSectionControls();
    this.renderPartTree();
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    if (this.assemblyStale) this.showToast(t(this.lang, "viewer.stale"), "warn");
  }

  private buildAssembly() {
    if (this.assemblyPending || !this.canBuildAssembly()) return;
    this.assemblyPending = true;
    this.assemblyError = null;
    const id = ++this.requestCounter;
    this.activeAssemblyRequestId = id;
    this.assemblyBuildRevision = this.modelRevision;
    this.worker.postMessage({ type: "assembly", id, form: this.form });
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
  }

  private refreshAccessoryIssues() {
    this.accessoryIssues = this.design
      ? getAccessoryIssues(this.design, this.form.accessories)
      : [];
  }

  private hasInvalid(categories: ChangeCategory[]): boolean {
    for (const path of this.invalidFields) {
      if (categories.includes(categoryForPath(path))) return true;
    }
    return false;
  }

  private get designReady(): boolean {
    return (
      this.design !== null &&
      !this.designPending &&
      !this.designError &&
      !this.hasInvalid(["design"])
    );
  }

  private get modelParamsReady(): boolean {
    return !this.hasInvalid(["mesh", "accessories"]);
  }

  private get profileParamsReady(): boolean {
    return !this.hasInvalid(["profiles"]);
  }

  private canBuildAssembly(): boolean {
    return (
      this.designReady &&
      this.modelParamsReady &&
      this.accessoryIssues.length === 0 &&
      !this.assemblyPending
    );
  }

  private canExport3D(): boolean {
    return (
      this.canBuildAssembly() &&
      this.assembly !== null &&
      !this.assemblyStale &&
      !this.assemblyPending &&
      !this.assemblyError
    );
  }

  private canExportProfiles(): boolean {
    return this.designReady && this.profileParamsReady;
  }

  private modelBlockReason(): string | null {
    if (this.designPending) return t(this.lang, "export.disabledPending");
    if (!this.design) {
      return t(
        this.lang,
        this.designError
          ? "export.disabledDesignError"
          : "export.disabledNoBuild",
      );
    }
    if (
      this.designError ||
      this.hasInvalid(["design", "mesh", "accessories"])
    ) {
      return t(this.lang, "export.disabledDesignError");
    }
    if (this.accessoryIssues.length) {
      return t(this.lang, "export.disabledHardware");
    }
    if (this.assemblyPending) return t(this.lang, "export.disabledPending");
    if (!this.assembly) return t(this.lang, "export.disabledNoBuild");
    if (this.assemblyError) {
      return t(this.lang, "export.disabledDesignError");
    }
    if (this.assemblyStale) return t(this.lang, "export.disabledStale");
    return null;
  }

  private updateActionStates() {
    const canBuild = this.canBuildAssembly();
    const can3D = this.canExport3D();
    const canProfiles = this.canExportProfiles() && this.profilePlot !== null;
    this.els.buildButton.disabled = !canBuild;
    this.els.emptyBuild.disabled = !canBuild;
    this.els.staleBuild.disabled = !canBuild;
    this.updateSlotButtons();
    this.els.buildButton.textContent =
      this.assemblyPending || this.designPending
        ? t(this.lang, "common.calculating")
        : this.assembly
          ? t(this.lang, "common.rebuild3d")
          : t(this.lang, "common.build3d");
    for (const button of [
      this.els.exportStlAssembly,
      this.els.exportStlAll,
      this.els.exportFreecad,
      this.els.exportSolidcraft,
    ]) {
      button.disabled = !can3D;
    }
    for (const button of [
      this.els.exportProfileAll,
      this.els.exportAllProfiles,
      this.els.exportCurrentSvg,
      this.els.exportCurrentDxf,
    ]) {
      button.disabled = !canProfiles;
    }
    const reason = this.modelBlockReason();
    this.els.exportModelHint.hidden = !reason;
    this.els.exportModelHint.textContent = reason ?? "";
    for (const button of [
      this.els.exportStlAssembly,
      this.els.exportStlAll,
      this.els.exportFreecad,
      this.els.exportSolidcraft,
    ]) {
      button.title = reason ?? "";
    }
    this.els.emptyBuild.disabled = !canBuild;
    this.els.staleBuild.disabled = !canBuild;
  }

  private scheduleAutoSave() {
    if (!this.storageAvailable) return;
    if (this.autoSaveTimer !== null) {
      window.clearTimeout(this.autoSaveTimer);
    }
    this.autoSaveTimer = window.setTimeout(() => {
      this.autoSaveTimer = null;
      this.flushAutoSave();
    }, 300);
  }

  private flushAutoSave() {
    if (this.autoSaveTimer !== null) {
      window.clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    if (!this.storageAvailable) return;
    const ok = saveAutoSave({
      form: this.form,
      view: { smoothShading: this.smoothShading },
    });
    if (ok) {
      this.lastAutoSaveAt = Date.now();
      this.updateAutosaveStatus();
    } else {
      this.storageAvailable = false;
      this.updateStorageUi();
      this.showToast(t(this.lang, "storage.saveFailed"), "warn");
    }
  }

  private formatSavedAt(timestamp: number): string {
    const date = new Date(timestamp);
    if (!timestamp || !Number.isFinite(date.getTime())) {
      return t(this.lang, "storage.unknownTime");
    }
    return date.toLocaleString(this.lang === "ru" ? "ru-RU" : "en-US", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  private describeStoredForm(form: GeneratorForm): string {
    const scheme = form.accessories.includeGears
      ? t(this.lang, `gearScheme.${form.accessories.gearScheme}`)
      : t(this.lang, "storage.gearsOff");
    return t(this.lang, "storage.summary", {
      d: fmt(form.transmission.rollerD, 2),
      starts: form.transmission.rollerStarts,
      pitch: fmt(form.transmission.rollerPitch, 2),
      rollers: form.transmission.rollerCount,
      scheme,
    });
  }

  private updateAutosaveStatus() {
    this.els.autosaveDot.classList.toggle("is-off", !this.storageAvailable);
    if (!this.storageAvailable) {
      this.els.autosaveStatus.textContent = t(
        this.lang,
        "storage.unavailable",
      );
    } else if (this.lastAutoSaveAt > 0) {
      this.els.autosaveStatus.textContent = t(
        this.lang,
        "storage.autoSavedAt",
        { time: this.formatSavedAt(this.lastAutoSaveAt) },
      );
    } else {
      this.els.autosaveStatus.textContent = t(this.lang, "storage.autoReady");
    }
  }

  private updateSlotButtons() {
    const slot = this.savedSlots[this.selectedSlot] ?? null;
    this.els.slotSelect.disabled = !this.storageAvailable;
    this.els.slotSave.disabled =
      !this.storageAvailable || this.invalidFields.size > 0;
    this.els.slotLoad.disabled = !this.storageAvailable || !slot;
    this.els.slotDelete.disabled = !this.storageAvailable || !slot;
  }

  private updateStorageUi() {
    if (!this.storageAvailable) {
      this.els.slotSelect.replaceChildren();
      this.els.slotSelect.disabled = true;
      this.els.slotMeta.textContent = t(this.lang, "storage.unavailable");
      this.updateAutosaveStatus();
      this.updateSlotButtons();
      return;
    }
    const options = Array.from({ length: SLOT_COUNT }, (_, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      const slot = this.savedSlots[index];
      const tail = slot
        ? this.formatSavedAt(slot.savedAt)
        : t(this.lang, "storage.empty");
      option.textContent = `${t(this.lang, "storage.slotN", {
        n: index + 1,
      })} — ${tail}`;
      return option;
    });
    this.els.slotSelect.replaceChildren(...options);
    if (this.selectedSlot < 0 || this.selectedSlot >= SLOT_COUNT) {
      this.selectedSlot = 0;
    }
    this.els.slotSelect.value = String(this.selectedSlot);
    const slot = this.savedSlots[this.selectedSlot];
    this.els.slotMeta.textContent = slot
      ? this.describeStoredForm(slot.form)
      : t(this.lang, "storage.emptySlot");
    this.updateAutosaveStatus();
    this.updateSlotButtons();
  }

  private saveCurrentSlot() {
    if (!this.storageAvailable || this.invalidFields.size > 0) return;
    const index = this.selectedSlot;
    if (this.savedSlots[index]) {
      if (
        !window.confirm(
          t(this.lang, "storage.confirmOverwrite", { n: index + 1 }),
        )
      ) {
        return;
      }
    }
    const ok = saveSlot(index, {
      form: this.form,
      view: { smoothShading: this.smoothShading },
    });
    if (!ok) {
      this.showToast(t(this.lang, "storage.saveFailed"), "error");
      return;
    }
    this.savedSlots = loadSlots();
    this.updateStorageUi();
    this.showToast(t(this.lang, "storage.saved", { n: index + 1 }), "info");
  }

  private loadSelectedSlot() {
    const slot = this.savedSlots[this.selectedSlot];
    if (!slot) return;
    this.form = sanitizeForm(slot.form);
    this.smoothShading = slot.view.smoothShading;
    this.designError = null;
    this.assemblyError = null;
    this.invalidFields.clear();
    this.syncAllFields();
    this.viewer.setSmoothShading(this.smoothShading);
    this.els.smoothShading.checked = this.smoothShading;
    this.touchModel();
    this.scheduleDesignCompute(0);
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    this.updateStorageUi();
    this.scheduleAutoSave();
    this.showToast(
      t(this.lang, "storage.loaded", { n: this.selectedSlot + 1 }),
      "info",
    );
  }

  private deleteSelectedSlot() {
    const index = this.selectedSlot;
    if (!this.savedSlots[index]) return;
    if (
      !window.confirm(
        t(this.lang, "storage.confirmDelete", { n: index + 1 }),
      )
    ) {
      return;
    }
    if (!deleteSlot(index)) {
      this.showToast(t(this.lang, "storage.saveFailed"), "error");
      return;
    }
    this.savedSlots = loadSlots();
    this.updateStorageUi();
    this.showToast(t(this.lang, "storage.deleted", { n: index + 1 }), "info");
  }

  private updateStatusCard() {
    const lang = this.lang;
    const esc = escapeHtml;
    let kind: "ok" | "info" | "warn" | "error" = "info";
    let text = "";
    let showIssues = false;

    if (this.invalidFields.size > 0) {
      kind = "error";
      text = t(lang, "status.invalidFields");
    } else if (this.designError) {
      kind = "error";
      text = `${t(lang, "status.error")}: ${localizeMessage(this.designError, lang)}`;
    } else if (this.designPending) {
      kind = "info";
      text = t(lang, "status.calculating");
    } else if (!this.design) {
      kind = "info";
      text = t(lang, "status.noDesign");
    } else if (this.designProblems.length || this.accessoryIssues.length) {
      kind = this.designProblems.length ? "error" : "warn";
      text = t(lang, "status.failed");
      showIssues = true;
    } else if (this.designWarnings.length) {
      kind = "warn";
      text = t(lang, "status.warnings");
      showIssues = true;
    } else {
      kind = "ok";
      text = t(lang, "status.passed");
    }

    const metrics = this.design
        ? `<div class="metrics-grid">
            <div class="metric"><span class="metric-label">${esc(t(lang, "result.feed"))}</span><span class="metric-value">${fmt(this.design.getOutputFeed(), 4)} ${esc(t(lang, "unit.mmPerRev"))}</span></div>
            <div class="metric"><span class="metric-label">${esc(t(lang, "result.centerDistance"))}</span><span class="metric-value">${fmt(this.design.getCenterDistance(), 3)} ${esc(t(lang, "unit.mm"))}</span></div>
            <div class="metric"><span class="metric-label">${esc(t(lang, "result.gearTeeth"))}</span><span class="metric-value">${this.gearTeethText()}</span></div>
            <div class="metric"><span class="metric-label">${esc(t(lang, "result.rollerCount"))}</span><span class="metric-value">${this.design.rollerCount}</span></div>
          </div>`
        : "";

    const issues: string[] = [];
    if (showIssues && this.design) {
      for (const problem of this.designProblems)
        issues.push(
          `<li class="issue is-error">${esc(localizeMessage(problem, lang))}</li>`,
        );
      for (const problem of this.accessoryIssues)
        issues.push(
          `<li class="issue is-error">${esc(localizeMessage(problem, lang))}</li>`,
        );
      for (const warning of this.designWarnings)
        issues.push(
          `<li class="issue is-warn">${esc(localizeMessage(warning, lang))}</li>`,
        );
    }
    const issueList = issues.length
      ? `<ul class="issue-list">${issues.join("")}</ul>`
      : "";

    this.els.statusCard.innerHTML = `
      <div class="status-line is-${kind}">
        <span class="status-dot" aria-hidden="true"></span>
        <span>${esc(text)}</span>
      </div>
      ${metrics}
      ${issueList}`;
    this.els.statusCard.classList.toggle(
      "is-outdated",
      Boolean(this.design && !this.designReady),
    );
  }

  private gearTeethText(): string {
    if (!this.design) return "—";
    if (!this.form.accessories.includeGears) return "—";
    const d = deriveAccessories(this.design, this.form.accessories);
    if (d.gearScheme === "screw") {
      if (d.gearTeethScrew <= 0 || d.gearTeethRoller <= 0) return "—";
      return `${formatGearTooth(d.gearTeethScrew)} / ${formatGearTooth(
        d.gearTeethRoller,
      )}`;
    }
    if (d.gearTeethRing <= 0 || d.gearTeethRoller <= 0) return "—";
    return `${formatGearTooth(d.gearTeethRing)} / ${formatGearTooth(
      d.gearTeethRoller,
    )}`;
  }

  private updateViewerChrome() {
    const lang = this.lang;
    const hasAssembly = this.assembly !== null;
    this.els.viewerEmpty.hidden = hasAssembly || this.assemblyPending;
    this.els.viewerBusy.hidden = !this.assemblyPending;
    this.els.viewerStale.hidden = !(
      hasAssembly &&
      this.assemblyStale &&
      !this.assemblyPending &&
      !this.assemblyError
    );
    this.els.viewerError.hidden = !this.assemblyError;
    this.els.viewerErrorText.textContent = this.assemblyError
      ? `${t(lang, "viewer.error")}: ${localizeMessage(this.assemblyError, lang)}`
      : "";
    this.els.partsTree.hidden = !hasAssembly;
    this.els.sectionCard.hidden = !hasAssembly;
    const viewerCorner =
      this.els.resetView.closest<HTMLElement>(".viewer-corner");
    if (viewerCorner) viewerCorner.hidden = !hasAssembly;
    const viewerHint = this.root.querySelector<HTMLElement>(".viewer-hint");
    if (viewerHint) viewerHint.hidden = !hasAssembly;
    this.els.viewerStats.textContent = this.assembly
      ? `${this.assembly.triangleCount.toLocaleString(
          lang === "ru" ? "ru-RU" : "en-US",
        )} ${t(lang, "viewer.triangles")}`
      : "";
    this.els.viewerEmptyText.textContent =
      this.design && this.accessoryIssues.length > 0
        ? t(lang, "viewer.emptyBlocked")
        : t(lang, "viewer.emptyText");
    this.els.sectionEnabled.checked = this.sectionEnabled;
    this.els.sectionFill.checked = this.sectionFill;
    this.els.sectionInvert.checked = this.sectionInvert;
    this.els.smoothShading.checked = this.smoothShading;
    this.els.emptyBuild.disabled = !this.canBuildAssembly();
    this.els.staleBuild.disabled = !this.canBuildAssembly();
  }

  private bindShellEvents() {
    this.els.tabAssembly.addEventListener("click", () =>
      this.setActiveTab("assembly"),
    );
    this.els.tabProfiles.addEventListener("click", () =>
      this.setActiveTab("profiles"),
    );

    for (const button of this.els.memberButtons) {
      button.addEventListener("click", () => {
        this.profileMember = button.dataset.member as MemberKey;
        this.updateProfileView();
      });
    }
    for (const button of this.els.viewButtons) {
      button.addEventListener("click", () => {
        this.profileView = button.dataset.view as ProfileView;
        this.updateProfileView();
      });
    }
    this.els.rawEnvelope.addEventListener("change", () => {
      this.showRawEnvelope = this.els.rawEnvelope.checked;
      this.plotter.setShowRaw(this.showRawEnvelope);
    });

    this.els.languageButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const lang = button.dataset.lang;
        if (lang === "ru" || lang === "en") this.applyLanguage(lang);
      });
    });

    this.els.buildButton.addEventListener("click", () => this.buildAssembly());
    this.els.emptyBuild.addEventListener("click", () => this.buildAssembly());
    this.els.staleBuild.addEventListener("click", () => this.buildAssembly());
    this.els.resetButton.addEventListener("click", () => this.resetForm());
    this.els.resetView.addEventListener("click", () => this.viewer.resetView());
    this.els.slotSelect.addEventListener("change", () => {
      const value = Number(this.els.slotSelect.value);
      if (Number.isInteger(value) && value >= 0 && value < SLOT_COUNT) {
        this.selectedSlot = value;
        this.updateStorageUi();
      }
    });
    this.els.slotSave.addEventListener("click", () => this.saveCurrentSlot());
    this.els.slotLoad.addEventListener("click", () => this.loadSelectedSlot());
    this.els.slotDelete.addEventListener("click", () => this.deleteSelectedSlot());

    this.els.showAllParts.addEventListener("click", () => {
      this.hiddenParts.clear();
      if (this.assembly) {
        for (const part of this.assembly.parts)
          this.viewer.setVisibility(part.id, true);
      }
      this.renderPartTree();
    });
    this.els.hideAllParts.addEventListener("click", () => {
      if (this.assembly) {
        this.hiddenParts = new Set(this.assembly.parts.map((part) => part.id));
        for (const part of this.assembly.parts)
          this.viewer.setVisibility(part.id, false);
      }
      this.renderPartTree();
    });
    this.els.partsTreeList.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const id = target.dataset.partId;
      if (!id) return;
      if (target.checked) this.hiddenParts.delete(id);
      else this.hiddenParts.add(id);
      this.viewer.setVisibility(id, target.checked);
    });

    this.els.sectionEnabled.addEventListener("change", () => {
      this.sectionEnabled = this.els.sectionEnabled.checked;
      this.applySection();
    });
    for (const button of this.els.sectionAxisButtons) {
      button.addEventListener("click", () => {
        this.sectionAxis = button.dataset.axis as SectionAxis;
        this.ensureSectionOffset();
        this.syncSectionControls();
        this.applySection();
      });
    }
    this.els.sectionOffsetRange.addEventListener("input", () => {
      const value = this.els.sectionOffsetRange.valueAsNumber;
      if (!Number.isFinite(value)) return;
      this.sectionOffsets[this.sectionAxis] = value;
      this.els.sectionOffsetNumber.value = fmt(value, 2);
      this.applySection();
    });
    this.els.sectionOffsetNumber.addEventListener("input", () => {
      const value = this.els.sectionOffsetNumber.valueAsNumber;
      if (!Number.isFinite(value) || !this.assembly) return;
      const bounds = this.assembly.bounds;
      const clamp = (v: number, min: number, max: number) =>
        Math.min(max, Math.max(min, v));
      const axis = this.sectionAxis;
      const clamped = clamp(value, bounds.min[AXIS_INDEX[axis]], bounds.max[AXIS_INDEX[axis]]);
      this.sectionOffsets[axis] = clamped;
      this.els.sectionOffsetRange.value = String(clamped);
      this.applySection();
    });
    this.els.sectionOffsetNumber.addEventListener("blur", () => {
      this.syncSectionControls();
    });
    this.els.sectionFill.addEventListener("change", () => {
      this.sectionFill = this.els.sectionFill.checked;
      this.applySection();
    });
    this.els.sectionInvert.addEventListener("change", () => {
      this.sectionInvert = this.els.sectionInvert.checked;
      this.applySection();
    });
    this.els.smoothShading.addEventListener("change", () => {
      this.smoothShading = this.els.smoothShading.checked;
      this.viewer.setSmoothShading(this.smoothShading);
      this.scheduleAutoSave();
    });

    this.els.exportProfileAll.addEventListener("click", () =>
      this.exportAllProfiles(),
    );
    this.els.exportAllProfiles.addEventListener("click", () =>
      this.exportAllProfiles(),
    );
    this.els.exportCurrentSvg.addEventListener("click", () =>
      this.exportCurrentProfile("svg"),
    );
    this.els.exportCurrentDxf.addEventListener("click", () =>
      this.exportCurrentProfile("dxf"),
    );
    this.els.exportStlAssembly.addEventListener("click", () =>
      this.exportStlAssembly(),
    );
    this.els.exportStlAll.addEventListener("click", () => this.exportStlAll());
    this.els.exportFreecad.addEventListener("click", () =>
      this.exportFreeCAD(),
    );
    this.els.exportSolidcraft.addEventListener("click", () =>
      this.exportSolidCraft(),
    );
  }

  private setActiveTab(tab: ActiveTab) {
    const assembly = tab === "assembly";
    this.els.tabAssembly.classList.toggle("is-active", assembly);
    this.els.tabProfiles.classList.toggle("is-active", !assembly);
    this.els.tabAssembly.setAttribute("aria-selected", String(assembly));
    this.els.tabProfiles.setAttribute("aria-selected", String(!assembly));
    this.els.paneAssembly.hidden = !assembly;
    this.els.paneProfiles.hidden = assembly;
    this.viewer.setActive(assembly);
    window.requestAnimationFrame(() => {
      if (assembly) this.viewer.resize();
      else this.plotter.resize();
    });
  }

  private updateProfileControls() {
    for (const button of this.els.memberButtons) {
      const active = button.dataset.member === this.profileMember;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    for (const button of this.els.viewButtons) {
      const active = button.dataset.view === this.profileView;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    this.els.rawEnvelopeWrap.hidden = !this.profilePlot?.envelope;
    this.els.rawEnvelope.checked = this.showRawEnvelope;
  }

  private updateProfileView() {
    if (!this.design) {
      this.profilePlot = null;
      this.plotter.setLanguage(this.lang);
      this.plotter.clear(this.lang);
      this.updateProfileStats();
      this.updateProfileControls();
      return;
    }
    const plot = getProfilePlot(
      this.design,
      this.profileMember,
      this.profileView,
      this.form.profiles,
    );
    this.profilePlot = plot;
    this.plotter.setPlot(
      plot,
      this.lang,
      this.showRawEnvelope && Boolean(plot.envelope),
    );
    this.updateProfileControls();
    this.updateProfileStats();
  }

  private updateProfileStats() {
    const design = this.design;
    const setMetric = (name: string, value: string) => {
      const element = this.els.profileStats.querySelector<HTMLElement>(
        `[data-metric="${name}"]`,
      );
      if (element) element.textContent = value;
    };
    if (!design) {
      for (const name of [
        "starts",
        "lead",
        "helix",
        "normalPitch",
        "meanRadius",
        "amplitude",
        "profileType",
        "rms",
      ]) {
        setMetric(name, "—");
      }
      return;
    }
    const member = getMember(design, this.profileMember);
    const mm = t(this.lang, "unit.mm");
    setMetric("starts", String(member.starts));
    setMetric("lead", `${fmt(member.getLead(), 3)} ${mm}`);
    setMetric(
      "helix",
      `${fmt((member.getHelixAngle() * 180) / Math.PI, 3)}°`,
    );
    setMetric("normalPitch", `${fmt(member.getNormalPitch(), 4)} ${mm}`);
    setMetric("meanRadius", `${fmt(member.getMeanRadius(), 4)} ${mm}`);
    setMetric("amplitude", `${fmt(member.amplitude, 4)} ${mm}`);
    setMetric(
      "profileType",
      t(
        this.lang,
        member.customProfile ? "profile.type.envelope" : "profile.type.sine",
      ),
    );
    const envelope = design.envelopes[this.profileMember as "screw" | "nut"];
    setMetric("rms", envelope ? envelope.rms.toExponential(2) : "—");
  }

  private partLabel(part: PartModel): string {
    if (part.kind === "screw") return t(this.lang, "part.screw");
    if (part.kind === "nut") return t(this.lang, "part.nut");
    const side = part.axial ? t(this.lang, `side.${part.axial}`) : "";
    if (part.kind === "roller")
      return t(this.lang, "part.roller", { n: part.instance ?? "" });
    if (part.kind === "screwGear")
      return t(this.lang, "part.screwGear", { side });
    if (part.kind === "ringGear")
      return t(this.lang, "part.ringGear", { side });
    if (part.kind === "rollerGear")
      return t(this.lang, "part.rollerGear", {
        n: part.instance ?? "",
        side,
      });
    return t(this.lang, "part.carrier", { side });
  }

  private renderPartTree() {
    if (!this.assembly) {
      this.els.partsTreeList.replaceChildren();
      return;
    }
    this.els.partsTreeList.innerHTML = this.assembly.parts
      .map((part) => {
        const checked = !this.hiddenParts.has(part.id);
        return `<label class="part-row">
          <input type="checkbox" data-part-id="${escapeHtml(part.id)}" ${checked ? "checked" : ""}>
          <span class="part-swatch" style="background:${escapeHtml(part.color)}"></span>
          <span class="part-name">${escapeHtml(this.partLabel(part))}</span>
        </label>`;
      })
      .join("");
  }

  private ensureSectionOffset(): number {
    const axis = this.sectionAxis;
    const existing = this.sectionOffsets[axis];
    if (existing !== null && Number.isFinite(existing)) return existing;
    if (!this.assembly) return 0;
    const bounds = this.assembly.bounds;
    const index = AXIS_INDEX[axis];
    const value = (bounds.min[index] + bounds.max[index]) / 2;
    this.sectionOffsets[axis] = value;
    return value;
  }

  private getSectionState(): SectionState {
    return {
      enabled: this.sectionEnabled,
      axis: this.sectionAxis,
      offset: this.ensureSectionOffset(),
      invert: this.sectionInvert,
      fill: this.sectionFill,
    };
  }

  private applySection() {
    if (!this.assembly) return;
    this.viewer.setSection(this.getSectionState());
  }

  private syncSectionControls() {
    if (!this.assembly) return;
    const bounds = this.assembly.bounds;
    const index = AXIS_INDEX[this.sectionAxis];
    const min = bounds.min[index];
    const max = bounds.max[index];
    const offset = this.ensureSectionOffset();
    this.els.sectionOffsetRange.min = String(min);
    this.els.sectionOffsetRange.max = String(max);
    this.els.sectionOffsetRange.step = "0.1";
    this.els.sectionOffsetRange.value = String(offset);
    this.els.sectionOffsetNumber.min = String(min);
    this.els.sectionOffsetNumber.max = String(max);
    this.els.sectionOffsetNumber.step = "0.1";
    this.els.sectionOffsetNumber.value = fmt(offset, 2);
    for (const button of this.els.sectionAxisButtons) {
      button.classList.toggle(
        "is-active",
        button.dataset.axis === this.sectionAxis,
      );
    }
    this.els.sectionEnabled.checked = this.sectionEnabled;
    this.els.sectionFill.checked = this.sectionFill;
    this.els.sectionInvert.checked = this.sectionInvert;
  }

  private resetForm() {
    this.form = createDefaultForm();
    this.designError = null;
    this.assemblyError = null;
    this.invalidFields.clear();
    this.syncAllFields();
    this.touchModel();
    this.scheduleDesignCompute(0);
    this.updateStatusCard();
    this.updateActionStates();
    this.updateViewerChrome();
    this.scheduleAutoSave();
  }

  private applyLanguage(lang: Lang) {
    this.lang = lang;
    saveLanguage(lang);
    applyTranslations(this.root, lang);
    this.applyDocumentLanguage();
    this.updateLanguageButtons();
    this.updateBuildButtonText();
    this.updateProfileStats();
    this.plotter.setLanguage(lang);
    this.renderStatusCardAfterLanguage();
    this.refreshFieldErrors();
    this.updateStorageUi();
  }

  private applyDocumentLanguage() {
    document.documentElement.lang = this.lang;
    document.title = t(this.lang, "app.documentTitle");
  }

  private updateLanguageButtons() {
    for (const button of this.els.languageButtons) {
      button.classList.toggle("is-active", button.dataset.lang === this.lang);
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.lang === this.lang),
      );
    }
  }

  private updateBuildButtonText() {
    this.els.buildButton.textContent =
      this.assemblyPending || this.designPending
        ? t(this.lang, "common.calculating")
        : this.assembly
          ? t(this.lang, "common.rebuild3d")
          : t(this.lang, "common.build3d");
  }

  private renderStatusCardAfterLanguage() {
    this.updateStatusCard();
    this.renderPartTree();
    this.updateViewerChrome();
    this.updateActionStates();
    this.updateProfileControls();
  }

  private showToast(message: string, kind: "info" | "warn" | "error" = "info") {
    this.els.toast.textContent = message;
    this.els.toast.dataset.kind = kind;
    this.els.toast.hidden = false;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.els.toast.hidden = true;
      this.toastTimer = null;
    }, 3200);
  }

  private requireDesign(): Design | null {
    if (!this.designReady || !this.design) {
      this.showToast(
        this.designPending
          ? t(this.lang, "export.disabledPending")
          : t(this.lang, "export.disabledDesignError"),
        "warn",
      );
      return null;
    }
    return this.design;
  }

  private require3D(): AssemblyModel | null {
    if (!this.canExport3D() || !this.assembly) {
      this.showToast(
        this.modelBlockReason() ?? t(this.lang, "export.disabledStale"),
        "warn",
      );
      return null;
    }
    return this.assembly;
  }

  private exportAllProfiles() {
    const design = this.requireDesign();
    if (!design) return;
    if (!this.profileParamsReady) {
      this.showToast(t(this.lang, "export.profileDisabled"), "warn");
      return;
    }
    try {
      const files = getProfileBundle(design, this.form.profiles, {
        includeReport: true,
        includeEnvelopeCsv: true,
        accessories: { ...this.form.accessories },
      });
      const zip = buildZip(
        files.map((file) => ({ name: file.name, data: file.content })),
      );
      downloadBytes(zip, "RST_profiles.zip", "application/zip");
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

  private currentProfileBaseName(): string {
    const prefix = this.profileMember;
    if (this.profileView === "axial") return `${prefix}_axial_profile`;
    if (this.profileView === "transverse")
      return `${prefix}_transverse_profile`;
    return `${prefix}_coil_lead_profile`;
  }

  private exportCurrentProfile(format: "svg" | "dxf") {
    const design = this.requireDesign();
    if (!design) return;
    if (!this.profileParamsReady || !this.profilePlot) {
      this.showToast(t(this.lang, "export.profileDisabled"), "warn");
      return;
    }
    const plot = this.profilePlot;
    const title = `${this.profileMember} ${this.profileView} profile`;
    const base = this.currentProfileBaseName();
    try {
      if (format === "svg") {
        const content = getSvgString(plot.polylines, {
          title,
          colored: false,
          yUp: true,
        });
        downloadText(content, `${base}.svg`, "image/svg+xml");
      } else {
        const content = getDxfString(
          plot.polylines,
          [this.profileMember],
          [plot.closed],
        );
        downloadText(content, `${base}.dxf`, "application/dxf");
      }
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

  private exportStlAssembly() {
    const assembly = this.require3D();
    if (!assembly) return;
    try {
      const data = getStlBinary(assembly.parts, true);
      downloadBytes(data, "RST_Assembly.stl", "model/stl");
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

  private exportStlAll() {
    const assembly = this.require3D();
    if (!assembly) return;
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = [
        {
          name: "RST_Assembly.stl",
          data: new Uint8Array(getStlBinary(assembly.parts, true)),
        },
      ];
      for (const part of assembly.parts) {
        entries.push({
          name: `parts/${part.id}.stl`,
          data: new Uint8Array(getStlBinary([part], false)),
        });
      }
      downloadBytes(
        buildZip(entries),
        "RST_Assembly_and_parts_STL.zip",
        "application/zip",
      );
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

  private exportFreeCAD() {
    const design = this.requireDesign();
    if (!design) return;
    if (!this.canExport3D()) {
      this.showToast(
        this.modelBlockReason() ?? t(this.lang, "export.disabledStale"),
        "warn",
      );
      return;
    }
    try {
      const data = getCadData(design, this.form.accessories, this.form.mesh);
      const macro = getFreeCADMacro(data);
      downloadText(macro, "RST_FreeCAD.FCMacro", "text/x-python");
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

  private exportSolidCraft() {
    const design = this.requireDesign();
    if (!design) return;
    if (!this.canExport3D()) {
      this.showToast(
        this.modelBlockReason() ?? t(this.lang, "export.disabledStale"),
        "warn",
      );
      return;
    }
    try {
      const script = getSolidCraftScript(
        design,
        this.form.accessories,
        this.form.mesh,
      );
      downloadText(script, "RST_SolidCraft.json", "application/json");
      this.showToast(t(this.lang, "export.started"), "info");
    } catch (error) {
      this.showToast(
        `${t(this.lang, "export.failed")}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "error",
      );
    }
  }

}

const AXIS_INDEX: Record<SectionAxis, 0 | 1 | 2> = {
  x: 0,
  y: 1,
  z: 2,
};

const formatGearTooth = (value: number) =>
  Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2);
