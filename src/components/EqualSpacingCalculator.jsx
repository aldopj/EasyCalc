import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  parseAndEvaluate,
  formatQuantity,
  convertDimensionlessToActiveUnit,
} from '../utils/parser';
import { formatProjectUnitSummary } from './SettingsDialog';
import { triggerHaptic } from '../utils/haptics';

function isMetricBaseUnit(baseUnit) {
  return baseUnit === 'mm' || baseUnit === 'cm' || baseUnit === 'm';
}

function evalLengthToInches(inputStr, baseUnit, variables) {
  if (!inputStr || !String(inputStr).trim()) return { ok: false, inches: 0 };
  const trimmed = String(inputStr).trim();
  try {
    let qty = parseAndEvaluate(trimmed, baseUnit, variables);
    if (qty.dimension === 0) {
      qty = convertDimensionlessToActiveUnit(qty, baseUnit);
    }
    if (qty.dimension === 1 && Number.isFinite(qty.value)) {
      return { ok: true, inches: Math.max(0, qty.value) };
    }
  } catch {
    // Fall through to invalid result
  }
  return { ok: false, inches: 0 };
}

function formatCrossSystemGap(gapIn, baseUnit, precision) {
  if (!Number.isFinite(gapIn) || gapIn < 0) return '';
  if (isMetricBaseUnit(baseUnit)) {
    const imp = formatQuantity(
      { value: gapIn, dimension: 1 },
      'in-fractional',
      precision || 16
    );
    return `${gapIn.toFixed(4)}" · ${imp.isApproximate ? '≈ ' : ''}${imp.formatted}`;
  }
  const mmVal = gapIn * 25.4;
  return `${gapIn.toFixed(4)}" · ${mmVal.toFixed(1)} mm`;
}

export default function EqualSpacingCalculator({
  projectName = 'Default Project',
  baseUnit = 'in-fractional',
  precision = 16,
  decimalPlaces = 1,
  variables = {},
  onSaveSpacingToNotes,
}) {
  const isMetric = isMetricBaseUnit(baseUnit);

  const [endMode, setEndMode] = useState('inside'); // 'inside' | 'flush'
  const [markRef, setMarkRef] = useState('left'); // 'left' | 'center'
  const [spanInput, setSpanInput] = useState(() =>
    isMetric ? '800 mm' : '34 1/2"'
  );
  const [countInput, setCountInput] = useState('3');
  const [thicknessInput, setThicknessInput] = useState(() =>
    isMetric ? '18 mm' : '3/4"'
  );
  const [activeField, setActiveField] = useState('span'); // 'span' | 'thickness'
  const [checkedMarks, setCheckedMarks] = useState(() => new Set());
  const [saveFeedback, setSaveFeedback] = useState('');
  const saveTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const savedVarList = useMemo(
    () =>
      Object.values(variables || {}).map((v) => ({
        ...v,
        liveFormatted: formatQuantity(v.qty, baseUnit, precision, decimalPlaces)
          .formatted,
      })),
    [variables, baseUnit, precision, decimalPlaces]
  );

  const layout = useMemo(() => {
    const spanEval = evalLengthToInches(spanInput, baseUnit, variables);
    const thickEval = evalLengthToInches(thicknessInput, baseUnit, variables);
    const qty = Math.max(0, Math.min(50, parseInt(countInput, 10) || 0));

    if (!spanEval.ok || spanEval.inches <= 0) {
      return { valid: false, reason: 'Enter a valid total span' };
    }
    if (qty < 1) {
      return { valid: false, reason: 'Enter at least 1 piece' };
    }
    if (endMode === 'flush' && qty < 2) {
      return {
        valid: false,
        reason: 'Flush Ends requires at least 2 pieces',
      };
    }

    const spanIn = spanEval.inches;
    const thickIn = thickEval.ok ? thickEval.inches : 0;
    const numGaps = endMode === 'inside' ? qty + 1 : qty - 1;
    const totalWoodIn = qty * thickIn;
    const remainingIn = spanIn - totalWoodIn;

    if (remainingIn < -0.0001) {
      return {
        valid: false,
        reason: 'Pieces exceed total span — reduce count or thickness',
      };
    }

    const safeRemaining = Math.max(0, remainingIn);
    const gapIn = safeRemaining / numGaps;
    const onCenterIn = gapIn + thickIn;

    const gapQty = { value: gapIn, dimension: 1 };
    const onCenterQty = { value: onCenterIn, dimension: 1 };
    const spanQty = { value: spanIn, dimension: 1 };

    const gapFmt = formatQuantity(gapQty, baseUnit, precision, decimalPlaces);
    const onCenterFmt = formatQuantity(
      onCenterQty,
      baseUnit,
      precision,
      decimalPlaces
    );
    const spanFmt = formatQuantity(spanQty, baseUnit, precision, decimalPlaces);

    const pieces = [];
    for (let i = 0; i < qty; i++) {
      const leftIn =
        endMode === 'inside'
          ? gapIn * (i + 1) + thickIn * i
          : (gapIn + thickIn) * i;
      const centerIn = leftIn + thickIn / 2;
      const leftFmt = formatQuantity(
        { value: leftIn, dimension: 1 },
        baseUnit,
        precision,
        decimalPlaces
      );
      const centerFmt = formatQuantity(
        { value: centerIn, dimension: 1 },
        baseUnit,
        precision,
        decimalPlaces
      );
      pieces.push({
        index: i + 1,
        leftIn,
        centerIn,
        leftFormatted: `${leftFmt.isApproximate ? '~' : ''}${leftFmt.formatted}`,
        centerFormatted: `${centerFmt.isApproximate ? '~' : ''}${centerFmt.formatted}`,
      });
    }

    return {
      valid: true,
      spanIn,
      thickIn,
      qty,
      numGaps,
      gapIn,
      gapQty,
      gapFormatted: `${gapFmt.isApproximate ? '~ ' : ''}${gapFmt.formatted}`,
      gapRawFormatted: gapFmt.formatted,
      gapCrossSystem: formatCrossSystemGap(gapIn, baseUnit, precision),
      onCenterFormatted: `${onCenterFmt.isApproximate ? '~ ' : ''}${onCenterFmt.formatted}`,
      spanFormatted: spanFmt.formatted,
      pieces,
    };
  }, [
    spanInput,
    countInput,
    thicknessInput,
    endMode,
    baseUnit,
    precision,
    decimalPlaces,
    variables,
  ]);

  // Reset checked pencil marks whenever the geometry changes
  useEffect(() => {
    setCheckedMarks(new Set());
  }, [spanInput, countInput, thicknessInput, endMode, markRef]);

  const handleToggleMark = (idx) => {
    triggerHaptic(6);
    setCheckedMarks((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleInsertVariable = (varName) => {
    triggerHaptic(8);
    const token = `[${varName}]`;
    if (activeField === 'thickness') {
      setThicknessInput(token);
    } else {
      setSpanInput(token);
    }
  };

  const handleSaveToNotes = () => {
    if (!layout.valid || !onSaveSpacingToNotes) return;
    triggerHaptic(8);
    const exprLabel =
      layout.thickIn > 0
        ? `Spacing (${spanInput.trim()} - ${layout.qty} × ${thicknessInput.trim()}) / ${layout.numGaps}`
        : `Spacing ${spanInput.trim()} / ${layout.numGaps}`;
    const marksSummary = layout.pieces
      .map(
        (p) =>
          `#${p.index}: ${markRef === 'left' ? p.leftFormatted : p.centerFormatted}`
      )
      .join(', ');

    onSaveSpacingToNotes({
      expr: exprLabel,
      result: layout.gapRawFormatted,
      qty: layout.gapQty,
      marksSummary: `Spacing (${markRef === 'left' ? 'Left Edge' : 'Centerline'}): ${marksSummary}`,
    });

    setSaveFeedback(`Saved gap & marks to ${projectName} Notes`);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      setSaveFeedback('');
    }, 2200);
  };

  const unitSummary = formatProjectUnitSummary(
    baseUnit,
    precision,
    decimalPlaces
  );

  const svgWidth = 380;
  const padX = 12;
  const barW = svgWidth - padX * 2;
  const barY = 16;
  const barH = 26;

  return (
    <div className="panel-card spacing-card">
      <div className="spacing-header">
        <div>
          <h2 className="spacing-title">Equal Spacing &amp; Layout Marks</h2>
          <p className="spacing-subtitle">
            Hook tape at 0 — cumulative marks avoid stacked rounding error.
          </p>
        </div>

        <div
          className="spacing-mode-toggle"
          role="group"
          aria-label="End spacing style"
        >
          <button
            type="button"
            className={`pill-btn ${endMode === 'inside' ? 'active' : ''}`}
            aria-pressed={endMode === 'inside'}
            onClick={() => {
              triggerHaptic(8);
              setEndMode('inside');
            }}
          >
            Inside
          </button>
          <button
            type="button"
            className={`pill-btn ${endMode === 'flush' ? 'active' : ''}`}
            aria-pressed={endMode === 'flush'}
            onClick={() => {
              triggerHaptic(8);
              setEndMode('flush');
            }}
          >
            Flush Ends
          </button>
        </div>
      </div>

      {/* Inputs */}
      <div className="spacing-inputs-grid">
        <div className="input-field">
          <label htmlFor="spacing-span">Total Span</label>
          <input
            id="spacing-span"
            type="text"
            className="text-input spacing-mono-input"
            value={spanInput}
            onFocus={() => setActiveField('span')}
            onChange={(e) => setSpanInput(e.target.value)}
            placeholder={isMetric ? 'e.g. 800 mm' : 'e.g. 34 1/2"'}
          />
        </div>

        <div className="input-field">
          <label htmlFor="spacing-count">Pieces (Qty)</label>
          <input
            id="spacing-count"
            type="number"
            min={endMode === 'flush' ? 2 : 1}
            max="50"
            step="1"
            className="text-input spacing-mono-input"
            value={countInput}
            onChange={(e) => setCountInput(e.target.value)}
          />
        </div>

        <div className="input-field">
          <label htmlFor="spacing-thickness">Piece Width / Thick</label>
          <input
            id="spacing-thickness"
            type="text"
            className="text-input spacing-mono-input"
            value={thicknessInput}
            onFocus={() => setActiveField('thickness')}
            onChange={(e) => setThicknessInput(e.target.value)}
            placeholder={isMetric ? 'e.g. 18 mm' : 'e.g. 3/4"'}
          />
        </div>
      </div>

      {/* Saved Project Variables Quick-Fill */}
      {savedVarList.length > 0 && (
        <div className="spacing-vars-row">
          <span className="setting-label">
            Tap to fill {activeField === 'thickness' ? 'Thickness' : 'Span'}:
          </span>
          <div className="spacing-var-chips">
            {savedVarList.map((v) => (
              <button
                key={v.name}
                type="button"
                className="spacing-var-chip"
                onClick={() => handleInsertVariable(v.name)}
              >
                <span className="spacing-var-chip-name">{v.name}</span>
                <span className="spacing-var-chip-val">{v.liveFormatted}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Visual Diagram & Gap Readout */}
      <div className="spacing-diagram-card">
        {!layout.valid ? (
          <div className="spacing-invalid-msg">{layout.reason}</div>
        ) : (
          <>
            <div className="spacing-gap-row">
              <div>
                <div className="setting-label">
                  Exact Gap ({layout.numGaps}{' '}
                  {layout.numGaps === 1 ? 'gap' : 'gaps'})
                </div>
                <div className="spacing-gap-value">{layout.gapFormatted}</div>
              </div>
              <div className="spacing-gap-meta">
                <div className="spacing-gap-cross">{layout.gapCrossSystem}</div>
                <div className="spacing-gap-oc">
                  On-center: {layout.onCenterFormatted}
                </div>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${svgWidth} 58`}
              className="spacing-svg"
              role="img"
              aria-label={`Equal spacing layout: ${layout.qty} pieces across ${layout.spanFormatted} with ${layout.gapFormatted} gap`}
            >
              <rect
                x={padX}
                y={barY}
                width={barW}
                height={barH}
                rx="4"
                fill="#171c26"
                stroke="rgba(148,163,184,0.35)"
                strokeWidth="1.2"
              />

              {/* Highlight first gap */}
              {(() => {
                const scale = barW / layout.spanIn;
                const firstGapX =
                  endMode === 'inside' ? padX : padX + layout.thickIn * scale;
                const firstGapW = Math.max(2, layout.gapIn * scale);
                const showGapText = firstGapW >= 54;
                return (
                  <>
                    <rect
                      x={firstGapX}
                      y={barY + 1}
                      width={firstGapW}
                      height={barH - 2}
                      fill="rgba(56,189,248,0.16)"
                    />
                    {layout.pieces.map((p) => {
                      const px = padX + p.leftIn * scale;
                      const pw = Math.max(3, layout.thickIn * scale);
                      const tickX =
                        padX +
                        (markRef === 'left' ? p.leftIn : p.centerIn) * scale;
                      const isChecked = checkedMarks.has(p.index);
                      return (
                        <g key={p.index}>
                          <rect
                            x={px}
                            y={barY + 1}
                            width={pw}
                            height={barH - 2}
                            rx="1.5"
                            fill={isChecked ? '#16a34a' : '#d97706'}
                            stroke={isChecked ? '#4ade80' : '#f59e0b'}
                            strokeWidth="1"
                          />
                          <line
                            x1={tickX}
                            y1={barY + barH}
                            x2={tickX}
                            y2={barY + barH + 7}
                            stroke={isChecked ? '#4ade80' : '#38bdf8'}
                            strokeWidth="1.6"
                          />
                        </g>
                      );
                    })}
                    {showGapText && (
                      <text
                        x={firstGapX + firstGapW / 2}
                        y={barY + 17}
                        textAnchor="middle"
                        fill="#38bdf8"
                        fontSize="12"
                        fontWeight="700"
                        fontFamily="'SF Mono', ui-monospace, Menlo, monospace"
                      >
                        {layout.gapRawFormatted}
                      </text>
                    )}
                  </>
                );
              })()}

              <text
                x={padX}
                y={barY - 4}
                fill="#94a3b8"
                fontSize="12"
                fontFamily="'SF Mono', ui-monospace, Menlo, monospace"
              >
                0
              </text>
              <text
                x={padX + barW}
                y={barY - 4}
                textAnchor="end"
                fill="#94a3b8"
                fontSize="12"
                fontFamily="'SF Mono', ui-monospace, Menlo, monospace"
              >
                {layout.spanFormatted}
              </text>
            </svg>
          </>
        )}
      </div>

      {/* Cumulative Tape Marks */}
      {layout.valid && (
        <div className="spacing-marks-section">
          <div className="spacing-marks-header">
            <span className="setting-label">
              Tape Marks from Left (tap to check off)
            </span>
            <div className="spacing-mark-toggle" role="group" aria-label="Mark reference">
              <button
                type="button"
                className={`pill-btn ${markRef === 'left' ? 'active' : ''}`}
                aria-pressed={markRef === 'left'}
                onClick={() => {
                  triggerHaptic(8);
                  setMarkRef('left');
                }}
              >
                Left Edge
              </button>
              <button
                type="button"
                className={`pill-btn ${markRef === 'center' ? 'active' : ''}`}
                aria-pressed={markRef === 'center'}
                onClick={() => {
                  triggerHaptic(8);
                  setMarkRef('center');
                }}
              >
                Centerline
              </button>
            </div>
          </div>

          <div className="spacing-marks-grid">
            {layout.pieces.map((p) => {
              const isChecked = checkedMarks.has(p.index);
              const markText =
                markRef === 'left' ? p.leftFormatted : p.centerFormatted;
              return (
                <button
                  key={p.index}
                  type="button"
                  className={`spacing-mark-chip${isChecked ? ' checked' : ''}`}
                  aria-pressed={isChecked}
                  onClick={() => handleToggleMark(p.index)}
                  title={
                    isChecked
                      ? `Piece #${p.index} marked off`
                      : `Tap to check off piece #${p.index}`
                  }
                >
                  <span className="spacing-mark-idx">
                    {isChecked ? '✓' : `#${p.index}`}
                  </span>
                  <strong className="spacing-mark-val">{markText}</strong>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="spacing-footer">
        <span
          className={`spacing-footer-meta${saveFeedback ? ' saved' : ''}`}
        >
          {saveFeedback ? `✓ ${saveFeedback}` : `${projectName} · ${unitSummary}`}
        </span>
        <button
          type="button"
          className="pill-btn active spacing-save-btn"
          disabled={!layout.valid}
          onClick={handleSaveToNotes}
        >
          + Save to Notes
        </button>
      </div>
    </div>
  );
}
