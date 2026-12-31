import React, { useCallback, useState } from 'react';
import Calculator from './components/Calculator';
import BoardFootEstimator from './components/BoardFootEstimator';
import EqualSpacingCalculator from './components/EqualSpacingCalculator';
import ReferenceChart from './components/ReferenceChart';
import ProjectExplorerDialog from './components/ProjectExplorerDialog';
import SettingsDialog from './components/SettingsDialog';
import { triggerHaptic } from './utils/haptics';
import {
  DEFAULT_PROJECT_SETTINGS,
  initializeProjectsState,
  createProject,
  selectProject,
  deleteProject,
  saveProjectFile,
  saveProjectSettings,
  loadProjectFile,
} from './utils/projectStorage';

export default function App() {
  const [activeTab, setActiveTab] = useState('calc');
  const [initialProjectsState] = useState(() => initializeProjectsState());
  const [projects, setProjects] = useState(initialProjectsState.projects);
  const [activeProjectId, setActiveProjectId] = useState(
    initialProjectsState.activeProjectId
  );
  const [activeProjectData, setActiveProjectData] = useState(
    initialProjectsState.activeProjectData
  );
  const [isExplorerOpen, setIsExplorerOpen] = useState(false);
  const [settingsProjectId, setSettingsProjectId] = useState(null);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0];
  const activeSettings =
    activeProjectData?.settings || DEFAULT_PROJECT_SETTINGS;

  const settingsProject = settingsProjectId
    ? projects.find((p) => p.id === settingsProjectId) || null
    : null;
  const settingsTargetValues = settingsProject
    ? settingsProject.id === activeProject.id
      ? activeSettings
      : {
          baseUnit:
            settingsProject.baseUnit ||
            loadProjectFile(settingsProject.id).settings.baseUnit,
          precision:
            settingsProject.precision ||
            loadProjectFile(settingsProject.id).settings.precision,
          decimalPlaces:
            settingsProject.decimalPlaces !== undefined
              ? settingsProject.decimalPlaces
              : loadProjectFile(settingsProject.id).settings.decimalPlaces,
        }
    : DEFAULT_PROJECT_SETTINGS;

  const handleSelectProject = useCallback(
    (projectId) => {
      const next = selectProject(projectId, projects);
      setActiveProjectId(next.activeProjectId);
      setActiveProjectData(next.activeProjectData);
      setIsExplorerOpen(false);
    },
    [projects]
  );

  const handleCreateProject = useCallback(
    (name) => {
      const created = createProject(name, projects);
      if (!created) return;
      setProjects(created.projects);
      setActiveProjectId(created.newProject.id);
      setActiveProjectData(created.activeProjectData);
      setIsExplorerOpen(false);
    },
    [projects]
  );

  const handleDeleteProject = useCallback(
    (projectId) => {
      if (settingsProjectId === projectId) {
        setSettingsProjectId(null);
      }
      const next = deleteProject(projectId, projects, activeProjectId);
      setProjects(next.projects);
      setActiveProjectId(next.activeProjectId);
      setActiveProjectData(next.activeProjectData);
    },
    [projects, activeProjectId, settingsProjectId]
  );

  const handleSaveProjectData = useCallback(
    (notes, variables, freeflowNotes) => {
      if (!activeProject) return;
      const currentSettings =
        activeProjectData?.settings || DEFAULT_PROJECT_SETTINGS;
      const updatedIndex = saveProjectFile(
        activeProject.id,
        activeProject.name,
        notes,
        variables,
        freeflowNotes,
        currentSettings
      );
      if (updatedIndex) {
        setProjects(updatedIndex);
      }
      setActiveProjectData((prev) => ({
        notes,
        variables,
        freeflowNotes,
        settings: prev?.settings || currentSettings,
      }));
    },
    [activeProject?.id, activeProject?.name, activeProjectData?.settings]
  );

  const handleUpdateProjectSettings = useCallback(
    (projectId, patch) => {
      if (!projectId) return;
      const current =
        projectId === activeProjectId
          ? activeSettings
          : loadProjectFile(projectId).settings;
      const { projects: updatedIndex, settings: savedSettings } =
        saveProjectSettings(projectId, { ...current, ...patch }, projects);
      setProjects(updatedIndex);
      if (projectId === activeProjectId) {
        setActiveProjectData((prev) => ({
          ...prev,
          settings: savedSettings,
        }));
      }
    },
    [activeProjectId, activeSettings, projects]
  );

  const handleSaveSpacingToNotes = useCallback(
    ({ expr, result, qty, marksSummary }) => {
      if (!activeProject || !qty) return;
      const existingNotes = Array.isArray(activeProjectData?.notes)
        ? activeProjectData.notes
        : [];
      const existingVars = activeProjectData?.variables || {};
      const existingFreeflow = activeProjectData?.freeflowNotes || '';
      const newNote = {
        id: Date.now(),
        expr,
        result,
        qty,
        varName: null,
      };
      const nextNotes = [newNote, ...existingNotes.slice(0, 199)];
      const nextFreeflow = marksSummary
        ? existingFreeflow.trim()
          ? `${existingFreeflow.trimEnd()}\n${marksSummary}`
          : marksSummary
        : existingFreeflow;
      handleSaveProjectData(nextNotes, existingVars, nextFreeflow);
    },
    [activeProject, activeProjectData, handleSaveProjectData]
  );

  return (
    <>
      <header className="app-header">
        <div className="header-left">
          <div className="brand">
            <svg
              className="brand-caliper-icon"
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Main scale beam */}
              <rect
                x="2"
                y="7"
                width="24"
                height="5"
                rx="1.2"
                fill="#272c38"
                stroke="#f59e0b"
                strokeWidth="1.8"
              />
              {/* Tick marks along beam */}
              <path
                d="M7 7v2.5M11 7v2M15 7v2.5M19 7v2M23 7v2.5"
                stroke="#f59e0b"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              {/* Fixed left jaw */}
              <path
                d="M2 7V3.5L5.5 7M2 12v11.5L6.5 18V12"
                fill="#f59e0b"
                stroke="#f59e0b"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              {/* Sliding vernier jaw */}
              <path
                d="M14 7V3.5L10.5 7M13.5 12v6l4.5 5.5V12"
                fill="#38bdf8"
                stroke="#38bdf8"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              {/* Slider carriage */}
              <rect
                x="12.5"
                y="6.2"
                width="6.5"
                height="6.6"
                rx="1"
                fill="#181b22"
                stroke="#38bdf8"
                strokeWidth="1.5"
              />
            </svg>
            <span className="brand-title">Pocket Calipers</span>
          </div>

          <button
            type="button"
            className="project-switcher-btn"
            onClick={() => {
              triggerHaptic(8);
              setIsExplorerOpen(true);
            }}
            aria-label={`Project: ${activeProject.name}. Open Project Explorer`}
            title="Open Projects & Project Settings"
          >
            <span className="project-switcher-icon" aria-hidden="true">
              📁
            </span>
            <span className="project-switcher-name">{activeProject.name}</span>
            <span className="project-switcher-caret" aria-hidden="true">
              ▾
            </span>
          </button>
        </div>

        <select
          aria-label="App Mode"
          className="mode-dropdown"
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value)}
        >
          <option value="calc">📏 Calculator</option>
          <option value="spacing">🪜 Equal Spacing</option>
          <option value="bf">🪵 Board Feet</option>
          <option value="chart">📐 Fraction Chart</option>
        </select>
      </header>

      <main className="app-content">
        {activeTab === 'calc' && (
          <Calculator
            key={activeProject.id}
            projectName={activeProject.name}
            baseUnit={activeSettings.baseUnit}
            precision={activeSettings.precision}
            decimalPlaces={activeSettings.decimalPlaces}
            initialNotes={activeProjectData.notes}
            initialVariables={activeProjectData.variables}
            initialFreeflowNotes={activeProjectData.freeflowNotes || ''}
            onSaveProjectData={handleSaveProjectData}
            onChangePrecision={(nextPrecision) =>
              handleUpdateProjectSettings(activeProject.id, {
                precision: nextPrecision,
              })
            }
            onChangeDecimalPlaces={(nextDecimals) =>
              handleUpdateProjectSettings(activeProject.id, {
                decimalPlaces: nextDecimals,
              })
            }
            onOpenProjectExplorer={() => setIsExplorerOpen(true)}
          />
        )}
        {activeTab === 'spacing' && (
          <EqualSpacingCalculator
            key={activeProject.id}
            projectName={activeProject.name}
            baseUnit={activeSettings.baseUnit}
            precision={activeSettings.precision}
            decimalPlaces={activeSettings.decimalPlaces}
            variables={activeProjectData.variables}
            onSaveSpacingToNotes={handleSaveSpacingToNotes}
          />
        )}
        {activeTab === 'bf' && <BoardFootEstimator />}
        {activeTab === 'chart' && <ReferenceChart />}
      </main>

      <ProjectExplorerDialog
        isOpen={isExplorerOpen}
        projects={projects}
        activeProjectId={activeProject.id}
        onClose={() => setIsExplorerOpen(false)}
        onSelectProject={handleSelectProject}
        onCreateProject={handleCreateProject}
        onDeleteProject={handleDeleteProject}
        onOpenProjectSettings={(projectId) => setSettingsProjectId(projectId)}
      />

      <SettingsDialog
        isOpen={Boolean(settingsProject)}
        projectName={settingsProject?.name || ''}
        baseUnit={settingsTargetValues.baseUnit}
        precision={settingsTargetValues.precision}
        decimalPlaces={settingsTargetValues.decimalPlaces}
        onChangeBaseUnit={(nextUnit) =>
          handleUpdateProjectSettings(settingsProjectId, { baseUnit: nextUnit })
        }
        onChangePrecision={(nextPrecision) =>
          handleUpdateProjectSettings(settingsProjectId, {
            precision: nextPrecision,
          })
        }
        onChangeDecimalPlaces={(nextDecimals) =>
          handleUpdateProjectSettings(settingsProjectId, {
            decimalPlaces: nextDecimals,
          })
        }
        onClose={() => setSettingsProjectId(null)}
      />
    </>
  );
}
