import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useId,
  memo,
} from 'react';
import {
  parseAndEvaluate,
  formatQuantity,
  convertDimensionlessToActiveUnit,
} from '../utils/parser';
import { PRECISIONS, isFractionalBaseUnit } from './SettingsDialog';
import { triggerHaptic } from '../utils/haptics';

const QUICK_DECIMAL_OPTIONS = [
  { value: 0, label: '1' },
  { value: 1, label: '0.1' },
  { value: 2, label: '0.01' },
  { value: 3, label: '0.001' },
  { value: 4, label: '0.0001' },
];

const QUICK_FRACTIONS = [
  '1/2',
  '1/4',
  '3/4',
  '1/8',
  '3/8',
  '5/8',
  '7/8',
  '1/16',
  '3/16',
  '5/16',
  '1/32',
  '1/64',
];

const UNITS = [
  { label: 'in (")', token: '"' },
  { label: "ft (')", token: "'" },
  { label: 'mm', token: 'mm ' },
  { label: 'cm', token: 'cm ' },
  { label: 'm', token: 'm ' },
  {
    label: 'x/y',
    token: '/',
    isFractionSlash: true,
    ariaLabel: 'Fraction slash',
    title: 'Enter fraction (e.g. 1 in 1 x/y 2)',
  },
];

const VAR_PRESETS = [
  'Width',
  'Height',
  'Length',
  'Depth',
  'Thickness',
  'Kerf',
  'Stile',
  'Rail',
  'Dado',
  'Reveal',
];

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatCrossSystemReadout(qty, baseUnit, precision, exactDec) {
  if (!qty || typeof qty.value !== 'number' || !Number.isFinite(qty.value)) {
    return exactDec || '';
  }
  if (qty.dimension !== 1) {
    return exactDec || '';
  }
  const isMetric = baseUnit === 'mm' || baseUnit === 'cm' || baseUnit === 'm';
  if (isMetric) {
    const imp = formatQuantity(qty, 'in-fractional', precision || 16);
    return `${imp.isApproximate ? '≈ ' : '· '}${imp.formatted}`;
  }
  const mmVal = qty.value * 25.4;
  return `· ${mmVal.toFixed(1)} mm`;
}

async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Renders fractional measurements (e.g. `57 5/8"`, `2' 6 1/2"`, `3/4"`)
 * with stacked numerator/denominator typography for Option C's display panel.
 */
function renderStackedValue(formatted) {
  if (typeof formatted !== 'string') return formatted;
  const match = formatted.match(/^(.*?)(\d+)\/(\d+)("?)$/);
  if (!match) return formatted;
  const [, rawPrefix, num, den, suffix] = match;
  const prefix = rawPrefix.replace(/\s+$/, '');
  const needsGap = prefix.length > 0 && prefix !== '-';
  return (
    <>
      {prefix}
      <span className={`stacked-frac${needsGap ? ' has-prefix' : ''}`}>
        <span className="stacked-frac-num">{num}</span>
        <span className="sr-only">/</span>
        <span className="stacked-frac-den">{den}</span>
      </span>
      {suffix}
    </>
  );
}

function formatWholeInchesLabel(wholeInches, baseUnit, sign) {
  if (baseUnit === 'ft-in') {
    const feet = Math.floor(wholeInches / 12);
    const remIn = wholeInches - feet * 12;
    return feet === 0 ? `${sign}${remIn}"` : `${sign}${feet}' ${remIn}"`;
  }
  return `${sign}${wholeInches}"`;
}

/**
 * Computes tick layout and marker position for the visual 1-inch (or 10mm) tape ruler.
 */
function computeRulerData(qty, baseUnit, precision, decimalPlaces = 1) {
  const safeQty = qty || { value: 0, dimension: 1 };

  if (safeQty.dimension >= 2) {
    return {
      isLength: false,
      tickCount: 16,
      ratio: null,
      activeTick: -1,
      leftLabel: '0',
      centerLabel:
        safeQty.dimension === 2 ? 'Area measurement' : 'Volume / Board Feet',
      rightLabel: '1',
      ariaLabel:
        safeQty.dimension === 2
          ? 'Visual ruler inactive for area measurement'
          : 'Visual ruler inactive for volume measurement',
    };
  }

  const lengthQty =
    safeQty.dimension === 0
      ? convertDimensionlessToActiveUnit(safeQty, baseUnit)
      : safeQty;
  const inches = Number.isFinite(lengthQty.value) ? lengthQty.value : 0;
  const sign = inches < 0 ? '-' : '';

  if (baseUnit === 'mm' || baseUnit === 'cm' || baseUnit === 'm') {
    const totalMm = Math.abs(inches * 25.4);
    const baseTenMm = Math.floor(totalMm / 10) * 10;
    const remMm = totalMm - baseTenMm;
    const ratio = Math.min(1, Math.max(0, remMm / 10));
    const nearestTick = Math.round(ratio * 10);
    const activeTick =
      Math.abs(ratio * 10 - nearestTick) < 0.08 ? nearestTick : -1;

    const leftLabel =
      baseUnit === 'cm'
        ? `${sign}${(baseTenMm / 10).toFixed(0)} cm`
        : `${sign}${baseTenMm} mm`;
    const rightLabel =
      baseUnit === 'cm'
        ? `${sign}${((baseTenMm + 10) / 10).toFixed(0)} cm`
        : `${sign}${baseTenMm + 10} mm`;
    const centerLabel = `${remMm.toFixed(decimalPlaces)} mm`;
    const mmSubdivisions = decimalPlaces === 0 ? 10 : 100;

    return {
      isLength: true,
      isMetric: true,
      tickCount: 10,
      ratio,
      snappedStep: Math.round(ratio * mmSubdivisions),
      maxStep: mmSubdivisions,
      activeTick,
      leftLabel,
      centerLabel,
      rightLabel,
      ariaLabel: `Visual metric ruler at ${centerLabel} between ${leftLabel} and ${rightLabel}`,
    };
  }

  const absInches = Math.abs(inches);
  let whole = Math.floor(absInches);
  const rawFrac = absInches - whole;

  let ratio = rawFrac;
  let centerLabel = '';

  if (baseUnit === 'in-decimal') {
    ratio = Math.min(1, Math.max(0, rawFrac));
    centerLabel = `${rawFrac.toFixed(decimalPlaces)}"`;
    const decSubdivisions = decimalPlaces <= 1 ? 10 : 100;
    const nearestTick = Math.round(ratio * 10);
    const activeTick =
      Math.abs(ratio * 10 - nearestTick) < 0.08 ? nearestTick : -1;
    return {
      isLength: true,
      isMetric: false,
      isDecimalInch: true,
      tickCount: 10,
      ratio,
      snappedStep: Math.round(ratio * decSubdivisions),
      maxStep: decSubdivisions,
      activeTick,
      leftLabel: `${sign}${whole}"`,
      centerLabel,
      rightLabel: `${sign}${whole + 1}"`,
      ariaLabel: `Visual decimal inch ruler at ${centerLabel} between ${sign}${whole}" and ${sign}${whole + 1}"`,
    };
  }

  let snappedNum = Math.round(rawFrac * precision);
  if (snappedNum === precision) {
    whole += 1;
    snappedNum = 0;
  }
  const fracVal = snappedNum / precision;
  ratio = fracVal;
  if (snappedNum === 0) {
    centerLabel =
      absInches === 0
        ? '0" (0.000")'
        : Math.abs(rawFrac) > 0.0001
        ? `~0" (${rawFrac.toFixed(3)}")`
        : '0" (exact)';
  } else {
    const d = gcd(snappedNum, precision);
    const sNum = snappedNum / d;
    const sDen = precision / d;
    const decStr = fracVal
      .toFixed(4)
      .replace(/0+$/, '')
      .replace(/\.$/, '');
    centerLabel = `${sNum}/${sDen}" (${decStr}")`;
  }

  const tickCount = precision <= 16 ? Math.max(precision, 4) : 16;
  const nearestTick = Math.round(ratio * tickCount);
  const activeTick =
    Math.abs(ratio * tickCount - nearestTick) < 0.08 ? nearestTick : -1;
  const leftLabel = formatWholeInchesLabel(whole, baseUnit, sign);
  const rightLabel = formatWholeInchesLabel(whole + 1, baseUnit, sign);

  return {
    isLength: true,
    isMetric: false,
    isDecimalInch: false,
    tickCount,
    ratio,
    snappedStep: snappedNum,
    maxStep: precision,
    activeTick,
    leftLabel,
    centerLabel,
    rightLabel,
    ariaLabel: `Visual inch ruler at ${centerLabel} between ${leftLabel} and ${rightLabel}`,
  };
}

/**
 * Zero-latency touch button for mobile PWA keypads.
 * Fires immediately on pointerdown so fast multi-finger or rapid-fire typing
 * on Android never drops digits due to touch movement or double-tap heuristics,
 * while ignoring the subsequent synthetic click and preserving keyboard accessibility.
 */
function FastButton({ onActivate, className, style, children, title, ariaLabel }) {
  const lastPointerDownRef = useRef(0);

  const handlePointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lastPointerDownRef.current = performance.now();
    e.currentTarget.setAttribute('data-pressed', 'true');
    triggerHaptic(8);
    onActivate(e);
  };

  const clearPressed = (e) => {
    if (e.currentTarget.hasAttribute('data-pressed')) {
      e.currentTarget.removeAttribute('data-pressed');
    }
  };

  const handleClick = (e) => {
    if (
      lastPointerDownRef.current > 0 &&
      performance.now() - lastPointerDownRef.current < 1000
    ) {
      return;
    }
    triggerHaptic(8);
    onActivate(e);
  };

  return (
    <button
      type="button"
      className={className}
      style={style}
      title={title}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerUp={clearPressed}
      onPointerCancel={clearPressed}
      onPointerLeave={clearPressed}
      onClick={handleClick}
    >
      {children}
    </button>
  );
}

/**
 * Memoized Keypad section so typing digits only updates the display card
 * without re-rendering all 38 keypad buttons on every keystroke.
 */
const CalculatorKeypads = memo(function CalculatorKeypads({
  onAppendToken,
  onClear,
  onBackspace,
  onEvaluateCommit,
}) {
  return (
    <>
      {/* Dedicated Woodworker Fraction Keys */}
      <div className="fraction-bar">
        {QUICK_FRACTIONS.map((frac) => (
          <FastButton
            key={frac}
            className="frac-key"
            onActivate={() => onAppendToken(frac)}
          >
            {frac}
          </FastButton>
        ))}
      </div>

      {/* Unit Input Bar */}
      <div className="unit-bar">
        {UNITS.map((u) => (
          <FastButton
            key={u.label}
            className={`unit-key${u.isFractionSlash ? ' frac-slash-key' : ''}`}
            ariaLabel={u.ariaLabel}
            title={u.title}
            onActivate={() => onAppendToken(u.token)}
          >
            {u.label}
          </FastButton>
        ))}
      </div>

      {/* Main Number & Operator Keypad (4x5) */}
      <div className="keypad-grid">
        <FastButton className="calc-key" onActivate={() => onAppendToken('(')}>
          (
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken(')')}>
          )
        </FastButton>
        <FastButton className="calc-key danger" onActivate={onClear}>
          C
        </FastButton>
        <FastButton className="calc-key op" onActivate={onBackspace}>
          ⌫
        </FastButton>

        <FastButton className="calc-key" onActivate={() => onAppendToken('7')}>
          7
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('8')}>
          8
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('9')}>
          9
        </FastButton>
        <FastButton className="calc-key op major-op" onActivate={() => onAppendToken(' / ')}>
          ÷
        </FastButton>

        <FastButton className="calc-key" onActivate={() => onAppendToken('4')}>
          4
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('5')}>
          5
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('6')}>
          6
        </FastButton>
        <FastButton className="calc-key op major-op" onActivate={() => onAppendToken(' * ')}>
          ×
        </FastButton>

        <FastButton className="calc-key" onActivate={() => onAppendToken('1')}>
          1
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('2')}>
          2
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('3')}>
          3
        </FastButton>
        <FastButton className="calc-key op major-op" onActivate={() => onAppendToken(' - ')}>
          −
        </FastButton>

        <FastButton className="calc-key" onActivate={() => onAppendToken('0')}>
          0
        </FastButton>
        <FastButton className="calc-key" onActivate={() => onAppendToken('.')}>
          .
        </FastButton>
        <FastButton className="calc-key op major-op" onActivate={() => onAppendToken(' + ')}>
          +
        </FastButton>
        <FastButton
          className="calc-key equal"
          ariaLabel="Equals and save to notes"
          onActivate={onEvaluateCommit}
        >
          =
        </FastButton>
      </div>
    </>
  );
});

export default function Calculator({
  projectName = 'Default Project',
  baseUnit = 'in-fractional',
  precision = 16,
  decimalPlaces = 1,
  initialNotes = [],
  initialVariables = {},
  initialFreeflowNotes = '',
  onSaveProjectData,
  onChangePrecision,
  onChangeDecimalPlaces,
  onOpenProjectExplorer,
}) {
  const [expression, setExpression] = useState('');
  const [committedQty, setCommittedQty] = useState(null);

  const [history, setHistory] = useState(() =>
    Array.isArray(initialNotes) ? initialNotes : []
  );
  const [variables, setVariables] = useState(() =>
    initialVariables && typeof initialVariables === 'object'
      ? initialVariables
      : {}
  );
  const [freeflowNotes, setFreeflowNotes] = useState(() =>
    typeof initialFreeflowNotes === 'string' ? initialFreeflowNotes : ''
  );
  const freeflowNotesId = useId();
  const resolutionPopoverId = useId();

  const [isTapeOpen, setIsTapeOpen] = useState(false);
  const [isVarPickerOpen, setIsVarPickerOpen] = useState(false);
  const [isResolutionPickerOpen, setIsResolutionPickerOpen] = useState(false);
  const [didCopyResult, setDidCopyResult] = useState(false);
  const [customAssignInput, setCustomAssignInput] = useState('');
  const hasCustomVarName = Boolean(customAssignInput.split('=')[0].trim());
  const [namingItemId, setNamingItemId] = useState(null);
  const [customTapeName, setCustomTapeName] = useState('');

  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [showCommitError, setShowCommitError] = useState(false);
  const [isRulerDragging, setIsRulerDragging] = useState(false);
  const displayCardRef = useRef(null);
  const copyResetTimerRef = useRef(null);
  const gestureStartY = useRef(null);
  const didDragRef = useRef(false);
  const lastCommittedExprRef = useRef(null);
  const lastValidEvalRef = useRef(null);
  const expressionRef = useRef(expression);
  expressionRef.current = expression;
  const committedQtyRef = useRef(null);
  const committedFormattedRef = useRef(null);
  const rulerTrackRef = useRef(null);
  const rulerDragRef = useRef(null);

  const usesFractions = isFractionalBaseUnit(baseUnit);
  const resolutionPillLabel = usesFractions
    ? `1/${precision}"`
    : decimalPlaces === 0
    ? '1'
    : `0.${'0'.repeat(decimalPlaces - 1)}1`;

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isResolutionPickerOpen) return undefined;
    const handlePointerDownOutside = (event) => {
      if (
        displayCardRef.current &&
        !displayCardRef.current.contains(event.target)
      ) {
        setIsResolutionPickerOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsResolutionPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isResolutionPickerOpen]);

  const lastPersistedRef = useRef(null);
  if (!lastPersistedRef.current) {
    lastPersistedRef.current = { history, variables, freeflowNotes };
  }

  const persistProjectData = useCallback(
    (nextNotes, nextVars, nextFreeflow = freeflowNotes) => {
      lastPersistedRef.current = {
        history: nextNotes,
        variables: nextVars,
        freeflowNotes: nextFreeflow,
      };
      onSaveProjectData?.(nextNotes, nextVars, nextFreeflow);
    },
    [onSaveProjectData, freeflowNotes]
  );

  // Automatically persist notes, variables & free-flow notes whenever they change for the active project
  useEffect(() => {
    if (
      lastPersistedRef.current.history === history &&
      lastPersistedRef.current.variables === variables &&
      lastPersistedRef.current.freeflowNotes === freeflowNotes
    ) {
      return;
    }
    persistProjectData(history, variables, freeflowNotes);
  }, [history, variables, freeflowNotes, persistProjectData]);

  // Format stored variables using current base unit and resolution
  const formattedVariablesList = useMemo(() => {
    return Object.values(variables).map((v) => ({
      ...v,
      liveFormatted: formatQuantity(v.qty, baseUnit, precision, decimalPlaces)
        .formatted,
    }));
  }, [variables, baseUnit, precision, decimalPlaces]);

  // Check if expression is currently expecting a number/variable slot
  const expectsOperand = useMemo(() => {
    const trimmed = expression.trim();
    if (!trimmed) return true;
    return /[+\-*/=(]$/.test(trimmed);
  }, [expression]);

  const evaluateExpressionString = useCallback(
    (exprStr) => {
      const buildSuccess = (qty) => {
        const fmt = formatQuantity(qty, baseUnit, precision, decimalPlaces);
        return {
          ok: true,
          qty,
          assignedVar: qty.assignedVar || null,
          ...fmt,
        };
      };

      const emptyState = buildSuccess({ value: 0, dimension: 1 });

      if (!exprStr.trim()) {
        lastValidEvalRef.current = emptyState;
        return emptyState;
      }
      try {
        const qty = parseAndEvaluate(exprStr, baseUnit, variables);
        const res = buildSuccess(qty);
        lastValidEvalRef.current = res;
        return res;
      } catch (err) {
        let previewEval = lastValidEvalRef.current || emptyState;
        const stripped = exprStr
          .replace(/(\s+\d+\/?\s*|\s*[+\-*/×÷−(]+\s*)$/, '')
          .trim();
        if (stripped && stripped !== exprStr.trim()) {
          try {
            const partialQty = parseAndEvaluate(stripped, baseUnit, variables);
            previewEval = buildSuccess(partialQty);
            lastValidEvalRef.current = previewEval;
          } catch {
            // Keep previous valid evaluation
          }
        }
        return {
          ok: false,
          error: err.message,
          preview: previewEval,
        };
      }
    },
    [baseUnit, precision, decimalPlaces, variables]
  );

  const evaluation = useMemo(
    () => evaluateExpressionString(expression),
    [expression, evaluateExpressionString]
  );

  const committedEval = useMemo(() => {
    if (!committedQty) return null;
    const fmt = formatQuantity(committedQty, baseUnit, precision, decimalPlaces);
    return {
      ok: true,
      qty: committedQty,
      assignedVar: null,
      ...fmt,
    };
  }, [committedQty, baseUnit, precision, decimalPlaces]);

  committedQtyRef.current = committedQty;
  committedFormattedRef.current = committedEval ? committedEval.formatted : null;

  const displayedEval =
    !expression.trim() && committedEval
      ? committedEval
      : evaluation.ok
      ? evaluation
      : evaluation.preview || {
          qty: { value: 0, dimension: 1 },
          formatted: '0"',
          exactDec: '0.0000 in',
          isApproximate: false,
          assignedVar: null,
        };

  const clearCommittedResult = useCallback(() => {
    committedQtyRef.current = null;
    committedFormattedRef.current = null;
    setCommittedQty(null);
  }, []);

  const formatNoteResult = useCallback(
    (item) => {
      if (!item?.qty || typeof item.qty.value !== 'number') {
        return item?.result || '';
      }
      return formatQuantity(item.qty, baseUnit, precision, decimalPlaces)
        .formatted;
    },
    [baseUnit, precision, decimalPlaces]
  );

  const dualReadoutText = useMemo(
    () =>
      formatCrossSystemReadout(
        displayedEval.qty,
        baseUnit,
        precision,
        displayedEval.exactDec
      ),
    [displayedEval.qty, displayedEval.exactDec, baseUnit, precision]
  );

  const handleCopyResult = useCallback(async () => {
    const textToCopy = displayedEval?.formatted;
    if (!textToCopy) return;
    triggerHaptic(8);
    const copied = await copyTextToClipboard(textToCopy);
    if (copied) {
      setDidCopyResult(true);
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setDidCopyResult(false);
      }, 1200);
    }
  }, [displayedEval?.formatted]);

  const rulerData = useMemo(
    () => computeRulerData(displayedEval.qty, baseUnit, precision, decimalPlaces),
    [displayedEval.qty, baseUnit, precision, decimalPlaces]
  );

  const recentTapeNotes = useMemo(
    () => [...history.slice(0, 2)].reverse(),
    [history]
  );

  const appendToken = useCallback((token) => {
    lastCommittedExprRef.current = null;
    setShowCommitError(false);
    setIsVarPickerOpen(false);
    setIsResolutionPickerOpen(false);
    const isBinaryOperator =
      token === ' + ' ||
      token === ' - ' ||
      token === ' * ' ||
      token === ' / ';
    const carriedResult = committedFormattedRef.current;

    committedQtyRef.current = null;
    committedFormattedRef.current = null;
    setCommittedQty(null);

    setExpression((prev) => {
      let next;
      if (!prev.trim() && isBinaryOperator && carriedResult) {
        next = `${carriedResult}${token}`;
      } else if (/^\d+\/\d+$/.test(token) && /[\d"']$/.test(prev)) {
        next = `${prev} ${token}`;
      } else if (/^\d$/.test(token) && /["']$/.test(prev)) {
        next = `${prev} ${token}`;
      } else {
        next = `${prev}${token}`;
      }
      expressionRef.current = next;
      return next;
    });
  }, []);

  const buildRulerDragContext = useCallback((expr, unit) => {
    const isMetricMode = unit === 'mm' || unit === 'cm' || unit === 'm';
    if (isMetricMode) {
      const mmMatch = expr.match(/^(.*?)(\d+(?:\.\d+)?)\s*mm\s*$/i);
      if (mmMatch) {
        const prefix = mmMatch[1];
        const baseTens = Math.floor(parseFloat(mmMatch[2]) / 10) * 10;
        return {
          mode: 'metric-replace',
          prefix,
          baseTens,
          lastStep: -1,
        };
      }
      const trimmedEnd = expr.trimEnd();
      const endsWithOp = !trimmedEnd || /[+\-*/=(]$/.test(trimmedEnd);
      return {
        mode: 'metric-insert',
        prefix: endsWithOp ? expr : `${trimmedEnd} + `,
        baseTens: 0,
        lastStep: -1,
      };
    }

    if (unit === 'in-decimal') {
      const decMatch = expr.match(/^(.*?)(\d+(?:\.\d+)?)("?)\s*$/);
      if (decMatch && !/\/\s*$/.test(decMatch[1])) {
        const prefix = decMatch[1];
        const whole = Math.floor(parseFloat(decMatch[2]));
        const trailingQuote = decMatch[3] || '';
        return {
          mode: 'decimal-in-replace',
          prefix,
          whole,
          trailingQuote,
          lastStep: -1,
        };
      }
      const trimmedEnd = expr.trimEnd();
      const endsWithOp = !trimmedEnd || /[+\-*/=(]$/.test(trimmedEnd);
      return {
        mode: 'decimal-in-insert',
        prefix: endsWithOp ? expr : `${trimmedEnd} + `,
        whole: 0,
        trailingQuote: '"',
        lastStep: -1,
      };
    }

    const fracMatch = expr.match(/^(.*?)(\s*)(\d+\/\d+)("?)\s*$/);
    if (fracMatch) {
      const rawPrefix = fracMatch[1];
      const trailingQuote = fracMatch[4] || '';
      const endsWithOp = /[+\-*/=(]\s*$/.test(rawPrefix);
      const cleanPrefix = endsWithOp ? rawPrefix : rawPrefix.trimEnd();
      const hasPrecedingNumber = /[\d"']$/.test(cleanPrefix);
      return {
        mode: 'imperial',
        cleanPrefix,
        trailingQuote,
        hasPrecedingNumber,
        lastStep: -1,
      };
    }

    const endsWithOp = /[+\-*/=(]\s*$/.test(expr);
    const cleanPrefix = endsWithOp ? expr : expr.trimEnd();
    const hasPrecedingNumber = /[\d"']$/.test(cleanPrefix);
    return {
      mode: 'imperial',
      cleanPrefix,
      trailingQuote: '',
      hasPrecedingNumber,
      lastStep: -1,
    };
  }, []);

  const applyRulerStep = useCallback(
    (dragCtx, step) => {
      if (!dragCtx || step === dragCtx.lastStep) return;
      const prevStep = dragCtx.lastStep;
      dragCtx.lastStep = step;

      if (dragCtx.mode === 'metric-replace' || dragCtx.mode === 'metric-insert') {
        const subPerMm = decimalPlaces === 0 ? 1 : 10;
        if (
          subPerMm === 1 ||
          Math.floor(step / subPerMm) !== Math.floor(prevStep / subPerMm) ||
          step % 5 === 0
        ) {
          if (
        dragCtx.mode === 'decimal-in-replace' ||
        dragCtx.mode === 'decimal-in-insert'
      ) {
        const decSubdivisions = decimalPlaces <= 1 ? 10 : 100;
        if (
          decSubdivisions === 10 ||
          Math.floor(step / 10) !== Math.floor(prevStep / 10) ||
          step % 5 === 0
        ) {
          triggerHaptic(6);
        }
        const val = dragCtx.whole + step / decSubdivisions;
        const formattedVal =
          decimalPlaces === 0
            ? String(Math.round(val))
            : val.toFixed(Math.min(2, decimalPlaces));
        const nextExpr =
          dragCtx.mode === 'decimal-in-insert' && step === 0
            ? dragCtx.prefix
            : `${dragCtx.prefix}${formattedVal}${dragCtx.trailingQuote}`;
        lastCommittedExprRef.current = null;
        clearCommittedResult();
        setShowCommitError(false);
        setIsVarPickerOpen(false);
        expressionRef.current = nextExpr;
        setExpression(nextExpr);
        return;
      }

      triggerHaptic(6);
        }
        const mmOffset = step / subPerMm;
        const mmStr =
          decimalPlaces === 0
            ? String(Math.round(dragCtx.baseTens + mmOffset))
            : (dragCtx.baseTens + mmOffset).toFixed(1);
        const nextExpr =
          dragCtx.mode === 'metric-insert' && step === 0
            ? dragCtx.prefix
            : `${dragCtx.prefix}${mmStr}mm`;
        lastCommittedExprRef.current = null;
        clearCommittedResult();
        setShowCommitError(false);
        setIsVarPickerOpen(false);
        expressionRef.current = nextExpr;
        setExpression(nextExpr);
        return;
      }

      if (
        dragCtx.mode === 'decimal-in-replace' ||
        dragCtx.mode === 'decimal-in-insert'
      ) {
        const decSubdivisions = decimalPlaces <= 1 ? 10 : 100;
        if (
          decSubdivisions === 10 ||
          Math.floor(step / 10) !== Math.floor(prevStep / 10) ||
          step % 5 === 0
        ) {
          triggerHaptic(6);
        }
        const val = dragCtx.whole + step / decSubdivisions;
        const formattedVal =
          decimalPlaces === 0
            ? String(Math.round(val))
            : val.toFixed(Math.min(2, decimalPlaces));
        const nextExpr =
          dragCtx.mode === 'decimal-in-insert' && step === 0
            ? dragCtx.prefix
            : `${dragCtx.prefix}${formattedVal}${dragCtx.trailingQuote}`;
        lastCommittedExprRef.current = null;
        clearCommittedResult();
        setShowCommitError(false);
        setIsVarPickerOpen(false);
        expressionRef.current = nextExpr;
        setExpression(nextExpr);
        return;
      }

      triggerHaptic(6);

      let nextExpr = '';
      if (step === 0) {
        if (dragCtx.cleanPrefix) {
          nextExpr =
            dragCtx.trailingQuote && !/["']$/.test(dragCtx.cleanPrefix)
              ? `${dragCtx.cleanPrefix}${dragCtx.trailingQuote}`
              : dragCtx.cleanPrefix;
        } else {
          nextExpr = '';
        }
      } else if (step >= precision) {
        const unitSuffix = dragCtx.trailingQuote || '"';
        nextExpr = dragCtx.cleanPrefix
          ? `${dragCtx.cleanPrefix}1${unitSuffix}`
          : `1${unitSuffix}`;
      } else {
        const d = gcd(step, precision);
        const sNum = step / d;
        const sDen = precision / d;
        const fracToken = `${sNum}/${sDen}${dragCtx.trailingQuote}`;
        if (!dragCtx.cleanPrefix) {
          nextExpr = fracToken;
        } else if (/[+\-*/=(]\s*$/.test(dragCtx.cleanPrefix)) {
          nextExpr = `${dragCtx.cleanPrefix}${fracToken}`;
        } else {
          nextExpr = `${dragCtx.cleanPrefix} ${fracToken}`;
        }
      }

      lastCommittedExprRef.current = null;
      clearCommittedResult();
      setShowCommitError(false);
      setIsVarPickerOpen(false);
      expressionRef.current = nextExpr;
      setExpression(nextExpr);
    },
    [precision, decimalPlaces, clearCommittedResult]
  );

  const updateRulerFromClientX = useCallback(
    (clientX) => {
      const track = rulerTrackRef.current;
      const dragCtx = rulerDragRef.current;
      if (!track || !dragCtx) return;
      const rect = track.getBoundingClientRect();
      if (!rect.width) return;
      const rawRatio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));

      if (dragCtx.mode === 'metric-replace' || dragCtx.mode === 'metric-insert') {
        const subPerMm = decimalPlaces === 0 ? 1 : 10;
        const totalSteps = 10 * subPerMm;
        const maxMmSteps =
          dragCtx.mode === 'metric-replace' ? totalSteps - 1 : totalSteps;
        const step = Math.min(
          maxMmSteps,
          Math.max(0, Math.round(rawRatio * totalSteps))
        );
        applyRulerStep(dragCtx, step);
        return;
      }

      if (
        dragCtx.mode === 'decimal-in-replace' ||
        dragCtx.mode === 'decimal-in-insert'
      ) {
        const decSubdivisions = decimalPlaces <= 1 ? 10 : 100;
        const maxDecSteps =
          dragCtx.mode === 'decimal-in-replace'
            ? decSubdivisions - 1
            : decSubdivisions;
        const step = Math.min(
          maxDecSteps,
          Math.max(0, Math.round(rawRatio * decSubdivisions))
        );
        applyRulerStep(dragCtx, step);
        return;
      }

      const maxStep = dragCtx.hasPrecedingNumber ? precision - 1 : precision;
      const step = Math.min(maxStep, Math.max(0, Math.round(rawRatio * precision)));
      applyRulerStep(dragCtx, step);
    },
    [precision, decimalPlaces, applyRulerStep]
  );

  const handleRulerPointerDown = useCallback(
    (e) => {
      if (!rulerData.isLength) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setIsResolutionPickerOpen(false);
      rulerDragRef.current = buildRulerDragContext(
        expressionRef.current,
        baseUnit
      );
      setIsRulerDragging(true);
      updateRulerFromClientX(e.clientX);
    },
    [rulerData.isLength, baseUnit, buildRulerDragContext, updateRulerFromClientX]
  );

  const handleRulerPointerMove = useCallback(
    (e) => {
      if (!rulerDragRef.current) return;
      updateRulerFromClientX(e.clientX);
    },
    [updateRulerFromClientX]
  );

  const handleRulerPointerEnd = useCallback((e) => {
    if (!rulerDragRef.current) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    rulerDragRef.current = null;
    setIsRulerDragging(false);
  }, []);

  const handleRulerKeyDown = useCallback(
    (e) => {
      if (!rulerData.isLength) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const isMetricMode =
        baseUnit === 'mm' || baseUnit === 'cm' || baseUnit === 'm';
      const dragCtx = buildRulerDragContext(expressionRef.current, baseUnit);
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const subPerMm = decimalPlaces === 0 ? 1 : 10;
      const totalMmSteps = 10 * subPerMm;
      const decSubdivisions = decimalPlaces <= 1 ? 10 : 100;
      const maxStep = isMetricMode
        ? dragCtx.mode === 'metric-replace'
          ? totalMmSteps - 1
          : totalMmSteps
        : baseUnit === 'in-decimal'
        ? dragCtx.mode === 'decimal-in-replace'
          ? decSubdivisions - 1
          : decSubdivisions
        : dragCtx.hasPrecedingNumber
        ? precision - 1
        : precision;
      const currentStep = rulerData.snappedStep ?? 0;
      const nextStep = Math.min(maxStep, Math.max(0, currentStep + delta));
      applyRulerStep(dragCtx, nextStep);
    },
    [rulerData, baseUnit, precision, decimalPlaces, buildRulerDragContext, applyRulerStep]
  );

  const insertVariableIntoExpression = useCallback(
    (varName) => {
      triggerHaptic(8);
      lastCommittedExprRef.current = null;
      clearCommittedResult();
      setShowCommitError(false);
      setExpression((prev) => {
        const trimmed = prev.trimEnd();
        let next;
        if (!trimmed) next = `[${varName}]`;
        else if (/[+\-*/=(]$/.test(trimmed)) next = `${trimmed} [${varName}]`;
        else next = `${prev} + [${varName}]`;
        expressionRef.current = next;
        return next;
      });
      setIsVarPickerOpen(false);
    },
    [clearCommittedResult]
  );

  const startVariableAssignment = useCallback(
    (varName) => {
      const clean = varName.trim().replace(/\s+/g, '_');
      if (!clean) return;
      triggerHaptic(8);
      lastCommittedExprRef.current = null;
      clearCommittedResult();
      setShowCommitError(false);
      setExpression((prev) => {
        const trimmed = prev.trim();
        const next =
          trimmed && !trimmed.includes('=')
            ? `${clean} = ${trimmed}`
            : `${clean} = `;
        expressionRef.current = next;
        return next;
      });
      setCustomAssignInput('');
      setIsVarPickerOpen(false);
    },
    [clearCommittedResult]
  );

  const handleBackspace = useCallback(() => {
    lastCommittedExprRef.current = null;
    setShowCommitError(false);
    setExpression((prev) => {
      const trimmedEnd = prev.trimEnd();
      if (!trimmedEnd) {
        expressionRef.current = '';
        return '';
      }

      let removed;
      const bracketMatch = trimmedEnd.match(/(\[[^\]]*\]?)$/);
      if (bracketMatch) {
        removed = trimmedEnd.slice(
          0,
          trimmedEnd.length - bracketMatch[1].length
        );
      } else {
        const identMatch = trimmedEnd.match(
          /(^|[^a-zA-Z0-9_])([a-zA-Z_][a-zA-Z0-9_]*)$/
        );
        if (identMatch) {
          removed = trimmedEnd.slice(
            0,
            trimmedEnd.length - identMatch[2].length
          );
        } else {
          removed = trimmedEnd.slice(0, -1);
        }
      }

      const next = removed.trimEnd();
      expressionRef.current = next;
      return next;
    });
  }, []);

  const handleClear = useCallback(() => {
    lastCommittedExprRef.current = null;
    clearCommittedResult();
    setShowCommitError(false);
    expressionRef.current = '';
    setExpression('');
    setIsVarPickerOpen(false);
    setIsResolutionPickerOpen(false);
  }, [clearCommittedResult]);

  const assignVariableToHistoryItem = (itemId, rawName) => {
    const cleanName = rawName.trim().replace(/\s+/g, '_');
    if (!cleanName) return;

    const targetItem = history.find((item) => item.id === itemId);
    if (!targetItem) return;

    const oldVarName = targetItem.varName;
    const storedQty =
      targetItem.qty.dimension === 0
        ? convertDimensionlessToActiveUnit(targetItem.qty, baseUnit)
        : targetItem.qty;

    const nextHistory = history.map((item) =>
      item.id === itemId ? { ...item, varName: cleanName } : item
    );

    const nextVariables = { ...variables };
    if (
      oldVarName &&
      oldVarName.toLowerCase() !== cleanName.toLowerCase()
    ) {
      const oldKey = oldVarName.toLowerCase();
      const stillUsed = nextHistory.some(
        (i) => i.varName && i.varName.toLowerCase() === oldKey
      );
      if (!stillUsed) {
        delete nextVariables[oldKey];
      }
    }

    nextVariables[cleanName.toLowerCase()] = {
      name: cleanName,
      qty: storedQty,
      formatted: targetItem.result,
    };

    setHistory(nextHistory);
    setVariables(nextVariables);
    persistProjectData(nextHistory, nextVariables);
    setNamingItemId(null);
    setCustomTapeName('');
  };

  const deleteHistoryItem = (itemId) => {
    const target = history.find((i) => i.id === itemId);
    const remaining = history.filter((i) => i.id !== itemId);
    let nextVariables = variables;

    if (target && target.varName) {
      const key = target.varName.toLowerCase();
      const stillUsed = remaining.some(
        (i) => i.varName && i.varName.toLowerCase() === key
      );
      if (!stillUsed && variables[key]) {
        nextVariables = { ...variables };
        delete nextVariables[key];
        setVariables(nextVariables);
      }
    }

    setHistory(remaining);
    persistProjectData(remaining, nextVariables);

    if (namingItemId === itemId) {
      setNamingItemId(null);
    }
    lastCommittedExprRef.current = null;
  };

  const clearAllHistory = () => {
    const nextVariables = { ...variables };
    history.forEach((item) => {
      if (item.varName) {
        delete nextVariables[item.varName.toLowerCase()];
      }
    });
    const emptyHistory = [];
    setHistory(emptyHistory);
    setVariables(nextVariables);
    persistProjectData(emptyHistory, nextVariables);
    setNamingItemId(null);
    lastCommittedExprRef.current = null;
  };

  const handleEvaluateCommit = () => {
    const currentExpr = expressionRef.current;
    if (!currentExpr.trim()) return;
    const currentEval =
      currentExpr === expression
        ? evaluation
        : evaluateExpressionString(currentExpr);

    if (!currentEval.ok) {
      setShowCommitError(true);
      return;
    }
    setShowCommitError(false);

    const currentTrimmed = currentExpr.trim();
    const resultTrimmed = currentEval.formatted.trim();

    const committed = {
      value: currentEval.qty.value,
      dimension: currentEval.qty.dimension,
    };

    // Do not add duplicate consecutive entries to Notes
    const isUnchangedRepeat =
      lastCommittedExprRef.current === currentTrimmed ||
      (history[0] &&
        (history[0].expr.trim() === currentTrimmed ||
          (history[0].result.trim() === currentTrimmed &&
            !currentEval.assignedVar)));

    if (!isUnchangedRepeat) {
      const storedQty =
        currentEval.qty.dimension === 0
          ? convertDimensionlessToActiveUnit(currentEval.qty, baseUnit)
          : currentEval.qty;

      const assignedName = currentEval.assignedVar || null;

      let nextVariables = variables;
      if (assignedName) {
        nextVariables = {
          ...variables,
          [assignedName.toLowerCase()]: {
            name: assignedName,
            qty: storedQty,
            formatted: currentEval.formatted,
          },
        };
        setVariables(nextVariables);
      }

      const nextHistory = [
        {
          id: Date.now(),
          expr: currentExpr,
          result: currentEval.formatted,
          qty: storedQty,
          varName: assignedName,
        },
        ...history.slice(0, 199),
      ];

      setHistory(nextHistory);
      persistProjectData(nextHistory, nextVariables);
    }

    committedQtyRef.current = committed;
    committedFormattedRef.current = currentEval.formatted;
    setCommittedQty(committed);
    lastCommittedExprRef.current = resultTrimmed;
    expressionRef.current = '';
    setExpression('');
    setIsVarPickerOpen(false);
    setIsResolutionPickerOpen(false);
  };

  const evaluateCommitRef = useRef(handleEvaluateCommit);
  evaluateCommitRef.current = handleEvaluateCommit;

  const stableEvaluateCommit = useCallback(() => {
    evaluateCommitRef.current();
  }, []);

  const handleGestureStart = (clientY) => {
    if (typeof clientY !== 'number') return;
    gestureStartY.current = clientY;
    didDragRef.current = false;
  };

  const handleGestureMove = (clientY) => {
    if (gestureStartY.current === null || typeof clientY !== 'number') return;
    const deltaY = clientY - gestureStartY.current;
    if (Math.abs(deltaY) > 6) {
      didDragRef.current = true;
    }
    if (!isTapeOpen && deltaY < 0) {
      setDragOffsetY(Math.max(deltaY, -420));
    } else if (isTapeOpen && deltaY > 0) {
      setDragOffsetY(Math.min(deltaY, 420));
    }
  };

  const handleGestureEnd = (clientY) => {
    if (gestureStartY.current === null) return;
    const endY = typeof clientY === 'number' ? clientY : gestureStartY.current;
    const deltaY = endY - gestureStartY.current;

    if (!isTapeOpen && deltaY < -35) {
      triggerHaptic(8);
      setIsTapeOpen(true);
    } else if (isTapeOpen && deltaY > 35) {
      triggerHaptic(8);
      setIsTapeOpen(false);
    }
    gestureStartY.current = null;
    setDragOffsetY(0);
  };

  const drawerStyle =
    dragOffsetY !== 0
      ? {
          transform: isTapeOpen
            ? `translateY(${Math.max(0, dragOffsetY)}px)`
            : `translateY(calc(100% - 2.875rem + ${dragOffsetY}px))`,
          transition: 'none',
        }
      : undefined;

  return (
    <div className="calc-stage">
      <div className="calc-main-scroll">
        {/* Main Live Calculator Display (Option C: Live Paper Tape + Inline Insert + Stacked Result + Visual Ruler) */}
        <div ref={displayCardRef} className="display-card">
          {/* Live Mini Paper Tape (Last 2 saved notes, tappable to reuse) */}
          <div className="mini-paper-tape" aria-label="Recent saved notes">
            {recentTapeNotes.length === 0 ? (
              <div className="mini-tape-empty">
                Saved notes appear here · Tap = to record
              </div>
            ) : (
              recentTapeNotes.map((item, idx) => (
                <button
                  key={item.id || idx}
                  type="button"
                  className="mini-tape-row"
                  onClick={() => {
                    triggerHaptic(8);
                    setIsResolutionPickerOpen(false);
                    if (item.varName) {
                      insertVariableIntoExpression(item.varName);
                    } else {
                      lastCommittedExprRef.current = null;
                      clearCommittedResult();
                      setShowCommitError(false);
                      expressionRef.current = item.expr;
                      setExpression(item.expr);
                    }
                  }}
                  title={
                    item.varName
                      ? `Tap to insert [${item.varName}]`
                      : `Tap to reuse ${item.expr}`
                  }
                >
                  {item.varName && (
                    <span className="mini-tape-var">{item.varName}</span>
                  )}
                  <span className="mini-tape-detail">
                    <span className="mini-tape-expr">{item.expr}</span>
                    <span className="mini-tape-eq" aria-hidden="true">
                      =
                    </span>
                    <strong className="mini-tape-res">
                      {formatNoteResult(item)}
                    </strong>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="expr-row">
            <input
              type="text"
              readOnly
              inputMode="none"
              aria-label="Measurement Expression"
              className="expr-input"
              value={expression}
              placeholder="Tap numbers or ← Insert"
            />
            <button
              type="button"
              className={`inline-var-slot-pill ${expectsOperand ? 'ready' : ''} ${
                isVarPickerOpen ? 'open' : ''
              }`}
              onClick={() => {
                triggerHaptic(8);
                setIsResolutionPickerOpen(false);
                setIsVarPickerOpen((prev) => !prev);
              }}
              title="Insert variable or set a named variable"
            >
              <span aria-hidden="true">←</span>
              <span>Insert</span>
            </button>
          </div>

          {/* Popover when clicking the empty Variable Pill in the display */}
          {isVarPickerOpen && (
            <div className="var-picker-popover">
              <div className="var-popover-section">
                <div className="var-popover-header">
                  <span>Insert Variable at Cursor</span>
                  <button
                    type="button"
                    className="popover-close-btn"
                    onClick={() => setIsVarPickerOpen(false)}
                  >
                    ✕
                  </button>
                </div>
                {formattedVariablesList.length === 0 ? (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    No variables saved yet. Set one below or name an item in Notes.
                  </div>
                ) : (
                  <div className="pill-row">
                    {formattedVariablesList.map((v) => (
                      <button
                        key={v.name}
                        type="button"
                        className="saved-var-chip"
                        onClick={() => insertVariableIntoExpression(v.name)}
                      >
                        <span className="saved-var-name">{v.name}</span>
                        <span className="saved-var-val">{v.liveFormatted}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="var-popover-section">
                <div className="var-popover-header">
                  <span>Set Variable (e.g. Kerf = 1/8)</span>
                </div>
                <div className="pill-row">
                  {VAR_PRESETS.map((preset) => {
                    const existingVar = formattedVariablesList.find(
                      (v) => v.name.toLowerCase() === preset.toLowerCase()
                    );
                    return (
                      <button
                        key={preset}
                        type="button"
                        className="pill-btn var-preset-btn"
                        onClick={() => startVariableAssignment(preset)}
                      >
                        <span className="var-preset-name">{preset} =</span>
                        {existingVar && (
                          <span className="var-preset-val">
                            {existingVar.liveFormatted}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="custom-var-row">
                  <input
                    type="text"
                    className="text-input custom-var-input"
                    placeholder="Custom name or e.g. kerf = 1/8"
                    value={customAssignInput}
                    onChange={(e) => setCustomAssignInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && hasCustomVarName) {
                        if (customAssignInput.includes('=')) {
                          const next = customAssignInput.trim();
                          clearCommittedResult();
                          expressionRef.current = next;
                          setExpression(next);
                          setCustomAssignInput('');
                          setIsVarPickerOpen(false);
                        } else {
                          startVariableAssignment(customAssignInput);
                        }
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={`pill-btn ${hasCustomVarName ? 'active' : ''}`}
                    disabled={!hasCustomVarName}
                    onClick={() => {
                      if (!hasCustomVarName) return;
                      triggerHaptic(8);
                      if (customAssignInput.includes('=')) {
                        const next = customAssignInput.trim();
                        clearCommittedResult();
                        expressionRef.current = next;
                        setExpression(next);
                        setCustomAssignInput('');
                        setIsVarPickerOpen(false);
                      } else {
                        startVariableAssignment(customAssignInput);
                      }
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="result-main" data-testid="calc-result">
            <div className="result-left-controls">
              <button
                type="button"
                className={`resolution-pill-btn${
                  isResolutionPickerOpen ? ' open' : ''
                }`}
                aria-expanded={isResolutionPickerOpen}
                aria-controls={resolutionPopoverId}
                aria-label={
                  usesFractions
                    ? `Fraction snap resolution: ${resolutionPillLabel}. Tap to change.`
                    : `Decimal resolution: ${resolutionPillLabel}. Tap to change.`
                }
                title={
                  usesFractions
                    ? 'Change fraction snap resolution'
                    : 'Change decimal resolution'
                }
                onClick={() => {
                  triggerHaptic(8);
                  setIsVarPickerOpen(false);
                  setIsResolutionPickerOpen((prev) => !prev);
                }}
              >
                <span>{resolutionPillLabel}</span>
                <span className="resolution-pill-caret" aria-hidden="true">
                  ▾
                </span>
              </button>

              {!evaluation.ok && showCommitError ? (
                <span className="result-exact-inline">
                  Complete the expression or tap ⌫
                </span>
              ) : displayedEval.assignedVar ? (
                <span className="result-exact-inline">
                  Tap = to save [{displayedEval.assignedVar}]
                </span>
              ) : (
                <button
                  type="button"
                  className={`dual-readout-btn${didCopyResult ? ' copied' : ''}`}
                  onClick={handleCopyResult}
                  aria-label={`Copy result ${displayedEval.formatted}`}
                  title={`Tap to copy ${displayedEval.formatted} (Exact: ${displayedEval.exactDec})`}
                >
                  {didCopyResult ? '✓ Copied' : dualReadoutText}
                </button>
              )}
            </div>

            <span className="result-main-inner">
              {!evaluation.ok && showCommitError ? (
                <span style={{ fontSize: '0.98rem', color: 'var(--text-muted)' }}>
                  ⋯ {evaluation.error}
                </span>
              ) : (
                <>
                  {displayedEval.assignedVar && (
                    <span className="assign-preview-tag">
                      {displayedEval.assignedVar} ←{' '}
                    </span>
                  )}
                  {displayedEval.isApproximate ? '~ ' : ''}
                  {renderStackedValue(displayedEval.formatted)}
                </>
              )}
            </span>
          </div>

          {/* Inline Single-Row Resolution Quick-Picker Popover */}
          {isResolutionPickerOpen && (
            <div
              id={resolutionPopoverId}
              className="resolution-picker-popover"
              role="region"
              aria-label={
                usesFractions
                  ? 'Fraction Snap Resolution'
                  : 'Decimal Resolution'
              }
            >
              <div className="var-popover-header">
                <span>
                  {usesFractions
                    ? 'Fraction Snap Resolution'
                    : 'Decimal Resolution'}
                </span>
                <button
                  type="button"
                  className="popover-close-btn"
                  aria-label="Close resolution picker"
                  onClick={() => {
                    triggerHaptic(8);
                    setIsResolutionPickerOpen(false);
                  }}
                >
                  ✕
                </button>
              </div>
              {usesFractions ? (
                <div className="resolution-picker-grid cols-6">
                  {PRECISIONS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`pill-btn resolution-option-btn${
                        precision === p ? ' active' : ''
                      }`}
                      aria-pressed={precision === p}
                      onClick={() => {
                        triggerHaptic(8);
                        onChangePrecision?.(p);
                        setIsResolutionPickerOpen(false);
                      }}
                    >
                      1/{p}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="resolution-picker-grid cols-5">
                  {QUICK_DECIMAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`pill-btn resolution-option-btn${
                        decimalPlaces === opt.value ? ' active' : ''
                      }`}
                      aria-pressed={decimalPlaces === opt.value}
                      onClick={() => {
                        triggerHaptic(8);
                        onChangeDecimalPlaces?.(opt.value);
                        setIsResolutionPickerOpen(false);
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Interactive Visual 1-Inch / 10mm Tape Measure Scale */}
          <div
            className={`visual-ruler${rulerData.isLength ? '' : ' inactive'}${
              isRulerDragging ? ' dragging' : ''
            }`}
            role="slider"
            tabIndex={rulerData.isLength ? 0 : -1}
            aria-label={rulerData.ariaLabel}
            aria-valuemin={0}
            aria-valuemax={rulerData.maxStep ?? precision}
            aria-valuenow={rulerData.snappedStep ?? 0}
            aria-valuetext={rulerData.centerLabel}
            onPointerDown={handleRulerPointerDown}
            onPointerMove={handleRulerPointerMove}
            onPointerUp={handleRulerPointerEnd}
            onPointerCancel={handleRulerPointerEnd}
            onKeyDown={handleRulerKeyDown}
            title="Touch and drag to enter a snapped fraction"
          >
            <div ref={rulerTrackRef} className="ruler-track" aria-hidden="true">
              {Array.from({ length: rulerData.tickCount + 1 }, (_, i) => {
                let sizeClass = 'tick-sm';
                if (i === 0 || i === rulerData.tickCount) {
                  sizeClass = 'tick-xl';
                } else if (i * 2 === rulerData.tickCount) {
                  sizeClass = 'tick-lg';
                } else if (
                  !rulerData.isMetric &&
                  !rulerData.isDecimalInch &&
                  rulerData.tickCount >= 4 &&
                  (i * 4) % rulerData.tickCount === 0
                ) {
                  sizeClass = 'tick-md';
                } else if (
                  !rulerData.isMetric &&
                  !rulerData.isDecimalInch &&
                  rulerData.tickCount >= 8 &&
                  (i * 8) % rulerData.tickCount === 0
                ) {
                  sizeClass = 'tick-sm-plus';
                }
                const isHit = rulerData.isLength && i === rulerData.activeTick;
                return (
                  <span
                    key={i}
                    className={`ruler-tick ${sizeClass}${isHit ? ' active' : ''}`}
                  />
                );
              })}
              {rulerData.isLength && rulerData.ratio !== null && (
                <span
                  className="ruler-marker"
                  style={{ left: `${(rulerData.ratio * 100).toFixed(3)}%` }}
                />
              )}
            </div>
            <div className="ruler-labels">
              <span>{rulerData.leftLabel}</span>
              <span className="ruler-center-label">{rulerData.centerLabel}</span>
              <span>{rulerData.rightLabel}</span>
            </div>
          </div>
        </div>

        {/* Memoized Fast-Response Keypads */}
        <CalculatorKeypads
          onAppendToken={appendToken}
          onClear={handleClear}
          onBackspace={handleBackspace}
          onEvaluateCommit={stableEvaluateCommit}
        />
      </div>

      {/* Unified Docked Bottom Sheet for Notes */}
      <div
        className={`cutlist-drawer ${isTapeOpen ? 'open' : ''}`}
        style={drawerStyle}
      >
        <div
          className="drawer-handle-lip"
          onTouchStart={(e) => handleGestureStart(e.touches[0]?.clientY)}
          onTouchMove={(e) => handleGestureMove(e.touches[0]?.clientY)}
          onTouchEnd={(e) => handleGestureEnd(e.changedTouches[0]?.clientY)}
          onMouseDown={(e) => handleGestureStart(e.clientY)}
          onMouseMove={(e) => handleGestureMove(e.clientY)}
          onMouseUp={(e) => handleGestureEnd(e.clientY)}
          onClick={() => {
            if (!didDragRef.current) {
              triggerHaptic(8);
              setIsTapeOpen((prev) => !prev);
            }
          }}
          role="button"
          tabIndex={0}
          aria-label={
            isTapeOpen
              ? 'Swipe down to close Notes'
              : 'Swipe up to open Notes'
          }
        >
          <div className="grabber-pill" />
          <div className="drawer-lip-row">
            <span className="drawer-lip-title">
              <span>Notes ·</span>
              <span className="drawer-project-name">{projectName}</span>
              <span className="drawer-count-badge">{history.length}</span>
            </span>
            {!isTapeOpen && history[0] ? (
              <span className="tape-latest-preview">
                Latest: {history[0].varName ? `[${history[0].varName}] ` : ''}
                {formatNoteResult(history[0])}
              </span>
            ) : (
              <span className="drawer-hint">
                {isTapeOpen ? 'Swipe down to close' : 'Swipe up to open'}
              </span>
            )}
          </div>
        </div>

        <div className="drawer-body">
          <div className="drawer-Subheader">
            <span className="drawer-subheader-text">
              {projectName} • Tap item to reuse or 🏷️ Name
            </span>
            <div className="drawer-subheader-actions">
              {onOpenProjectExplorer && (
                <button
                  type="button"
                  className="pill-btn"
                  onClick={onOpenProjectExplorer}
                >
                  Projects
                </button>
              )}
              {history.length > 0 && (
                <button
                  type="button"
                  className="pill-btn"
                  onClick={clearAllHistory}
                >
                  Clear All
                </button>
              )}
            </div>
          </div>

          <div className="sheet-list">
            {history.length === 0 ? (
              <div className="empty-tape">
                No saved notes in <strong>{projectName}</strong> yet. Tap <strong>=</strong> on the calculator to save measurements to this project.
              </div>
            ) : (
              history.map((item, idx) => {
                const isNaming = namingItemId === item.id;
                const liveResult = formatNoteResult(item);
                return (
                  <div key={item.id || idx} className="sheet-item-card">
                    <div
                      className="sheet-item"
                      onClick={() => {
                        if (item.varName) {
                          insertVariableIntoExpression(item.varName);
                        } else {
                          clearCommittedResult();
                          expressionRef.current = item.expr;
                          setExpression(item.expr);
                        }
                        setIsTapeOpen(false);
                      }}
                    >
                      <div className="sheet-item-body">
                        <div className="sheet-item-primary-row">
                          {item.varName && (
                            <span className="var-assigned-pill">
                              🏷️ {item.varName}
                            </span>
                          )}
                          <span className="sheet-item-res">
                            {item.varName ? `= ${liveResult}` : liveResult}
                          </span>
                        </div>
                        <div className="sheet-item-expr">{item.expr}</div>
                      </div>
                      <div className="sheet-item-actions">
                        <button
                          type="button"
                          className={`name-item-btn ${item.varName ? 'named' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setNamingItemId(isNaming ? null : item.id);
                            setCustomTapeName(item.varName || '');
                          }}
                        >
                          {item.varName ? 'Rename' : '🏷️ Name'}
                        </button>
                        <button
                          type="button"
                          className="delete-item-btn"
                          aria-label="Delete note"
                          title="Delete note"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteHistoryItem(item.id);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    {/* One-tap Woodworking Presets + Custom Name Input */}
                    {isNaming && (
                      <div className="tape-naming-panel">
                        <div className="setting-label">
                          Assign Variable Name (One-Tap Preset or Custom)
                        </div>
                        <div className="pill-row">
                          {VAR_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              className={`pill-btn var-preset-btn ${
                                item.varName === preset ? 'active' : ''
                              }`}
                              onClick={() =>
                                assignVariableToHistoryItem(item.id, preset)
                              }
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div className="custom-var-row">
                          <input
                            type="text"
                            className="text-input custom-var-input"
                            placeholder="Custom variable name (e.g. ShelfSpan)"
                            value={customTapeName}
                            onChange={(e) => setCustomTapeName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && customTapeName.trim()) {
                                assignVariableToHistoryItem(
                                  item.id,
                                  customTapeName
                                );
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="pill-btn active"
                            onClick={() =>
                              assignVariableToHistoryItem(item.id, customTapeName)
                            }
                          >
                            Save Name
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="freeflow-notes-section">
            <label htmlFor={freeflowNotesId} className="freeflow-notes-label">
              Free-Flow Notes
            </label>
            <textarea
              id={freeflowNotesId}
              className="text-input freeflow-notes-textarea"
              value={freeflowNotes}
              onChange={(e) => setFreeflowNotes(e.target.value)}
              placeholder="Jot down rough measurements, lumber notes, or reminders..."
            />
          </div>
        </div>
      </div>
    </div>
  );
}
