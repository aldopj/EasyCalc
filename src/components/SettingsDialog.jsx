import React, { useEffect, useId, useRef } from 'react';
import { triggerHaptic } from '../utils/haptics';

export const BASE_UNITS = [
  { id: 'in-fractional', label: 'in (1/x)' },
  { id: 'ft-in', label: 'ft & in' },
  { id: 'in-decimal', label: 'in (dec)' },
  { id: 'mm', label: 'mm' },
  { id: 'cm', label: 'cm' },
  { id: 'm', label: 'm' },
];

export const PRECISIONS = [2, 4, 8, 16, 32, 64];

export const DECIMAL_PLACES_OPTIONS = [
  { value: 0, label: '0 decimals (1)' },
  { value: 1, label: '1 decimal (0.1)' },
  { value: 2, label: '2 decimals (0.01)' },
  { value: 3, label: '3 decimals (0.001)' },
  { value: 4, label: '4 decimals (0.0001)' },
];

export function isFractionalBaseUnit(baseUnit) {
  return baseUnit === 'in-fractional' || baseUnit === 'ft-in';
}

export function formatProjectUnitSummary(
  baseUnit = 'in-fractional',
  precision = 16,
  decimalPlaces = 1
) {
  const match = BASE_UNITS.find((u) => u.id === baseUnit);
  const unitLabel = match ? match.label : 'in (1/x)';
  if (isFractionalBaseUnit(baseUnit)) {
    return `${unitLabel} · 1/${precision}"`;
  }
  const safeDec =
    typeof decimalPlaces === 'number' && decimalPlaces >= 0 ? decimalPlaces : 1;
  const stepLabel =
    safeDec === 0 ? '0 dec' : `0.${'0'.repeat(safeDec - 1)}1`;
  return `${unitLabel} · ${stepLabel}`;
}

export default function SettingsDialog({
  isOpen,
  projectName = 'Project',
  baseUnit,
  precision,
  decimalPlaces = 1,
  onChangeBaseUnit,
  onChangePrecision,
  onChangeDecimalPlaces,
  onClose,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const resolutionSelectId = useId();
  const usesFractions = isFractionalBaseUnit(baseUnit);

  // Sync React isOpen prop with native top-layer <dialog>.showModal() / .close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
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

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' })}
    >
      <div className="settings-dialog-shell">
        <div className="settings-dialog-header">
          <div>
            <h2 id={titleId} className="settings-dialog-title">
              Project Settings
            </h2>
            <p className="settings-dialog-subtitle">
              <strong>{projectName}</strong> — target output units and
              resolution.
            </p>
          </div>
          <button
            type="button"
            className="popover-close-btn settings-dialog-close"
            aria-label="Close Project Settings"
            onClick={() => {
              triggerHaptic(8);
              dialogRef.current?.close();
            }}
          >
            ✕
          </button>
        </div>

        <div className="settings-dialog-body">
          <div className="setting-group">
            <span className="setting-label">Target Base Unit</span>
            <div className="pill-row">
              {BASE_UNITS.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={`pill-btn ${baseUnit === u.id ? 'active' : ''}`}
                  onClick={() => {
                    triggerHaptic(8);
                    onChangeBaseUnit(u.id);
                  }}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-group">
            <label htmlFor={resolutionSelectId} className="setting-label">
              {usesFractions ? 'Fraction Resolution' : 'Decimal Places'}
            </label>
            {usesFractions ? (
              <select
                id={resolutionSelectId}
                className="select-input settings-snap-select"
                value={precision}
                onChange={(e) => {
                  triggerHaptic(8);
                  onChangePrecision(Number(e.target.value));
                }}
              >
                {PRECISIONS.map((p) => (
                  <option key={p} value={p}>
                    1/{p}"
                  </option>
                ))}
              </select>
            ) : (
              <select
                id={resolutionSelectId}
                className="select-input settings-snap-select"
                value={decimalPlaces}
                onChange={(e) => {
                  triggerHaptic(8);
                  onChangeDecimalPlaces(Number(e.target.value));
                }}
              >
                {DECIMAL_PLACES_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
