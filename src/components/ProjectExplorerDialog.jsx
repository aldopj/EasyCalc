import React, { useEffect, useId, useRef, useState } from 'react';
import { formatProjectUnitSummary } from './SettingsDialog';
import { triggerHaptic } from '../utils/haptics';

export default function ProjectExplorerDialog({
  isOpen,
  projects,
  activeProjectId,
  onClose,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenProjectSettings,
}) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const titleId = useId();
  const [newProjectName, setNewProjectName] = useState('');

  // Sync React isOpen prop with native top-layer <dialog>.showModal() / .close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setNewProjectName('');
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback for browsers without native `closedby="any"` support (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) {
      return undefined;
    }

    const handleBackdropClick = (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;

      if (isDialogContent) return;
      dialog.close();
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    triggerHaptic(8);
    onCreateProject(trimmed);
    setNewProjectName('');
  };

  return (
    <dialog
      ref={dialogRef}
      className="project-explorer-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' })}
    >
      <div className="project-explorer-shell">
        <div className="project-explorer-header">
          <div>
            <h2 id={titleId} className="project-explorer-title">
              Projects
            </h2>
            <p className="project-explorer-subtitle">
              Each project saves its own notes, units, and snap resolution.
            </p>
          </div>
          <button
            type="button"
            className="popover-close-btn project-explorer-close"
            aria-label="Close Project Explorer"
            onClick={() => {
              triggerHaptic(8);
              dialogRef.current?.close();
            }}
          >
            ✕
          </button>
        </div>

        <form className="project-create-form" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="text"
            className="text-input project-create-input"
            aria-label="New project name"
            placeholder="New project name (e.g. Dining Table)"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            maxLength={60}
          />
          <button
            type="submit"
            className="pill-btn active project-create-btn"
          >
            + New Project
          </button>
        </form>

        <ul className="project-list" aria-label="Saved projects">
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            const noteCount = Number(project.noteCount) || 0;
            const noteLabel = `${noteCount} ${noteCount === 1 ? 'note' : 'notes'}`;
            const unitSummary = formatProjectUnitSummary(
              project.baseUnit,
              project.precision,
              project.decimalPlaces
            );

            return (
              <li
                key={project.id}
                className={`project-row-item ${isActive ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="project-select-btn"
                  onClick={() => {
                    triggerHaptic(8);
                    onSelectProject(project.id);
                    dialogRef.current?.close();
                  }}
                >
                  <div className="project-row-main">
                    <span className="project-row-name">{project.name}</span>
                    {isActive && (
                      <span className="project-active-badge">Active</span>
                    )}
                  </div>
                  <div className="project-row-meta">
                    <span className="project-unit-badge">{unitSummary}</span>
                    <span className="project-note-count">{noteLabel}</span>
                  </div>
                </button>

                <div className="project-row-actions">
                  <button
                    type="button"
                    className="project-settings-btn"
                    aria-label={`Settings for ${project.name}`}
                    title={`Units & resolution for ${project.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic(8);
                      onOpenProjectSettings?.(project.id);
                    }}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="delete-item-btn project-delete-btn"
                    aria-label={`Delete project ${project.name}`}
                    title="Delete project"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic(8);
                      onDeleteProject(project.id);
                    }}
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
