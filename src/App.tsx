import { useState, useMemo, useRef, useEffect } from 'react';
import type { ChangeEvent } from 'react';
import {
  Calculator,
  Sun,
  Moon,
  ListTodo,
  ClipboardList,
  BookOpen,
  Save,
  Download,
  Upload,
  Plus,
  Trash2,
  TrendingUp,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Sparkles,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import type { EvaluationItem, MessagePart, ResultIconName } from './types';
import { calculate } from './calculator';
import { useTheme } from './useTheme';
import './App.css';

// Default evaluation items matching the original app
const defaultItems: EvaluationItem[] = [
  { id: '1', name: '중간고사', weight: 30, max: 100, score: null },
  { id: '2', name: '기말고사', weight: 30, max: 100, score: null },
  { id: '3', name: '수행평가 1', weight: 20, max: 100, score: null },
  { id: '4', name: '수행평가 2', weight: 20, max: 100, score: null },
];

type ItemPresetId = 'default' | 'single-exam' | 'no-exam' | 'arts';
type GradeLevel = 1 | 2 | 3;
type Semester = 1 | 2;

interface SavedSubject {
  id: string;
  name: string;
  grade: GradeLevel | null;
  semester: Semester | null;
  items: EvaluationItem[];
  targetScore: number;
  activeItemPresetId: ItemPresetId;
}

interface SavedSubjectsFile {
  app: 'score-calculator';
  version: 1;
  exportedAt: string;
  subjects: SavedSubject[];
}

const savedSubjectsStorageKey = 'score-calculator:saved-subjects';
const savedSubjectsFileName = 'score-calculator-subjects.json';

const itemPresets: {
  id: ItemPresetId;
  label: string;
  description: string;
  items: EvaluationItem[];
}[] = [
  {
    id: 'default',
    label: '기본',
    description: '중간 30%, 기말 30%, 수행 20% + 20%',
    items: defaultItems,
  },
  {
    id: 'single-exam',
    label: '고사 1회',
    description: '기말 40%, 수행 30% + 30%',
    items: [
      { id: 'single-final', name: '기말고사', weight: 40, max: 100, score: null },
      {
        id: 'single-task-1',
        name: '수행평가 1',
        weight: 30,
        max: 100,
        score: null,
      },
      {
        id: 'single-task-2',
        name: '수행평가 2',
        weight: 30,
        max: 100,
        score: null,
      },
    ],
  },
  {
    id: 'no-exam',
    label: '고사 없음',
    description: '수행 50% + 50%',
    items: [
      {
        id: 'no-exam-task-1',
        name: '수행평가 1',
        weight: 50,
        max: 100,
        score: null,
      },
      {
        id: 'no-exam-task-2',
        name: '수행평가 2',
        weight: 50,
        max: 100,
        score: null,
      },
    ],
  },
  {
    id: 'arts',
    label: '예체능',
    description: '수행 50% + 50%',
    items: [
      {
        id: 'arts-task-1',
        name: '수행평가 1',
        weight: 50,
        max: 100,
        score: null,
      },
      {
        id: 'arts-task-2',
        name: '수행평가 2',
        weight: 50,
        max: 100,
        score: null,
      },
    ],
  },
];

// Preset target score options
const standardTargetPresets = [
  { label: 'Grade A (90점)', value: 90 },
  { label: 'Grade B (80점)', value: 80 },
  { label: 'Grade C (70점)', value: 70 },
  { label: 'Grade D (60점)', value: 60 },
];

const artsTargetPresets = [
  { label: 'Grade A (80점)', value: 80 },
  { label: 'Grade B (60점)', value: 60 },
];

function parseNumber(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeAcquiredScore(score: number, max: number): number {
  if (max <= 0 || score < 0 || score > max) return score;
  return Math.min(Math.round(score), Math.floor(max + 1e-9));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isItemPresetId(value: unknown): value is ItemPresetId {
  return (
    value === 'default' ||
    value === 'single-exam' ||
    value === 'no-exam' ||
    value === 'arts'
  );
}

function parseGradeLevel(value: unknown): GradeLevel | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function parseSemester(value: unknown): Semester | null {
  return value === 1 || value === 2 ? value : null;
}

function formatSubjectLocation(
  grade: GradeLevel | null,
  semester: Semester | null,
): string {
  if (grade === null && semester === null) return '미분류';
  const gradeLabel = grade === null ? '학년 미분류' : `${grade}학년`;
  const semesterLabel = semester === null ? '학기 미분류' : `${semester}학기`;
  return `${gradeLabel} · ${semesterLabel}`;
}

function groupSubjectsByLocation(subjects: SavedSubject[]) {
  const groups = new Map<string, SavedSubject[]>();
  subjects.forEach((subject) => {
    const key = `${subject.grade ?? 'u'}-${subject.semester ?? 'u'}`;
    groups.set(key, [...(groups.get(key) ?? []), subject]);
  });

  return [...groups.entries()]
    .map(([key, groupedSubjects]) => ({
      key,
      subjects: groupedSubjects,
      grade: groupedSubjects[0].grade,
      semester: groupedSubjects[0].semester,
      label: formatSubjectLocation(
        groupedSubjects[0].grade,
        groupedSubjects[0].semester,
      ),
    }))
    .sort((a, b) => {
      const gradeOrder = (a.grade ?? 4) - (b.grade ?? 4);
      return gradeOrder || (a.semester ?? 3) - (b.semester ?? 3);
    });
}

function normalizeSavedSubject(value: unknown): SavedSubject | null {
  if (!isRecord(value)) return null;

  const rawItems = Array.isArray(value.items) ? value.items : [];
  const items = rawItems
    .map((item): EvaluationItem | null => {
      if (!isRecord(item)) return null;
      const score = item.score === null ? null : Number(item.score);
      const max = Number(item.max ?? 100);
      const normalizedScore =
        score !== null && Number.isFinite(score)
          ? normalizeAcquiredScore(score, max)
          : null;
      return {
        id: String(item.id ?? Date.now()),
        name: String(item.name ?? '평가 항목'),
        weight: Number(item.weight ?? 0),
        max,
        score: normalizedScore,
      };
    })
    .filter((item): item is EvaluationItem => item !== null);

  if (items.length === 0) return null;

  return {
    id: String(value.id ?? Date.now()),
    name: String(value.name ?? '가져온 과목').trim() || '가져온 과목',
    grade: parseGradeLevel(value.grade),
    semester: parseSemester(value.semester),
    items,
    targetScore: Number(value.targetScore ?? 90),
    activeItemPresetId: isItemPresetId(value.activeItemPresetId)
      ? value.activeItemPresetId
      : 'default',
  };
}

function parseSavedSubjectsPayload(payload: unknown): SavedSubject[] {
  const rawSubjects =
    isRecord(payload) && Array.isArray(payload.subjects)
      ? payload.subjects
      : Array.isArray(payload)
        ? payload
        : [];

  return rawSubjects
    .map(normalizeSavedSubject)
    .filter((subject): subject is SavedSubject => subject !== null);
}

function getUniqueSubjectName(name: string, existingNames: Set<string>): string {
  if (!existingNames.has(name)) return name;

  let index = 2;
  let nextName = `${name} (가져오기)`;
  while (existingNames.has(nextName)) {
    nextName = `${name} (가져오기 ${index})`;
    index += 1;
  }

  return nextName;
}

function mergeSavedSubjects(
  currentSubjects: SavedSubject[],
  importedSubjects: SavedSubject[],
): SavedSubject[] {
  const usedIds = new Set(currentSubjects.map((subject) => subject.id));
  const usedNames = new Set(currentSubjects.map((subject) => subject.name));

  const nextImportedSubjects = importedSubjects.map((subject) => {
    const name = getUniqueSubjectName(subject.name, usedNames);
    const id = usedIds.has(subject.id)
      ? `${subject.id}-imported-${Date.now()}-${usedIds.size}`
      : subject.id;

    usedNames.add(name);
    usedIds.add(id);

    return {
      ...subject,
      id,
      name,
    };
  });

  return [...currentSubjects, ...nextImportedSubjects];
}

function loadSavedSubjects(): SavedSubject[] {
  try {
    const raw = localStorage.getItem(savedSubjectsStorageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parseSavedSubjectsPayload(parsed);
  } catch {
    return [];
  }
}

function persistSavedSubjects(subjects: SavedSubject[]) {
  localStorage.setItem(savedSubjectsStorageKey, JSON.stringify(subjects));
}

// Map icon name strings to Lucide React components
const iconMap: Record<ResultIconName, React.ComponentType<{ className?: string }>> = {
  'help-circle': HelpCircle,
  'check-circle-2': CheckCircle2,
  'alert-circle': AlertCircle,
  'alert-triangle': AlertTriangle,
  sparkles: Sparkles,
};

function renderMessagePart(part: MessagePart, index: number) {
  switch (part.type) {
    case 'strong':
      return <strong key={index}>{part.value}</strong>;
    case 'break':
      return <br key={index} />;
    case 'text':
      return <span key={index}>{part.value}</span>;
    default:
      return null;
  }
}

function App() {
  const { theme, toggleTheme } = useTheme();
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const subjectSearchInputRef = useRef<HTMLInputElement>(null);
  const manageSubjectsButtonRef = useRef<HTMLButtonElement>(null);
  const lastSelectedSubjectIdRef = useRef<string | null>(null);
  const shiftSelectionModifierRef = useRef(false);
  const [items, setItems] = useState<EvaluationItem[]>(defaultItems);
  const [targetScore, setTargetScore] = useState<number>(90);
  const [activeItemPresetId, setActiveItemPresetId] =
    useState<ItemPresetId>('default');
  const [savedSubjects, setSavedSubjects] =
    useState<SavedSubject[]>(loadSavedSubjects);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [subjectName, setSubjectName] = useState<string>('');
  const [subjectGrade, setSubjectGrade] = useState<GradeLevel | null>(null);
  const [subjectSemester, setSubjectSemester] = useState<Semester | null>(null);
  const [isSubjectManagerOpen, setIsSubjectManagerOpen] = useState(false);
  const [isRangeSelectionMode, setIsRangeSelectionMode] = useState(false);
  const [rangeSelectionStartId, setRangeSelectionStartId] = useState<
    string | null
  >(null);
  const [rangeSelectionStatus, setRangeSelectionStatus] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkGrade, setBulkGrade] = useState('');
  const [bulkSemester, setBulkSemester] = useState('');
  const [pendingImportedSubjects, setPendingImportedSubjects] = useState<
    SavedSubject[] | null
  >(null);
  const [importNotice, setImportNotice] = useState<string>('');

  // Derived: total weight across all items
  const totalWeight = useMemo(
    () => items.reduce((sum, item) => sum + item.weight, 0),
    [items],
  );

  // Derived: calculation result recomputed whenever items or target changes
  const result = useMemo(
    () => calculate(items, targetScore),
    [items, targetScore],
  );

  // Determine which items are empty (for highlighting the target row)
  const emptyItemIds = useMemo(() => {
    const empties = items.filter(
      (item) => item.score === null || isNaN(item.score as number),
    );
    return empties.length === 1 ? [empties[0].id] : [];
  }, [items]);

  const filteredManageSubjects = useMemo(() => {
    const normalizedSearch = subjectSearch.trim().toLocaleLowerCase();
    return savedSubjects.filter((subject) => {
      const matchesSearch = subject.name
        .toLocaleLowerCase()
        .includes(normalizedSearch);
      const matchesGrade =
        gradeFilter === 'all' ||
        (gradeFilter === 'unclassified'
          ? subject.grade === null
          : subject.grade === Number(gradeFilter));
      const matchesSemester =
        semesterFilter === 'all' ||
        (semesterFilter === 'unclassified'
          ? subject.semester === null
          : subject.semester === Number(semesterFilter));
      return matchesSearch && matchesGrade && matchesSemester;
    });
  }, [savedSubjects, subjectSearch, gradeFilter, semesterFilter]);

  const manageSubjectGroups = useMemo(() => {
    return groupSubjectsByLocation(filteredManageSubjects);
  }, [filteredManageSubjects]);

  const savedSubjectGroups = useMemo(
    () => groupSubjectsByLocation(savedSubjects),
    [savedSubjects],
  );

  const allVisibleSubjectsSelected =
    filteredManageSubjects.length > 0 &&
    filteredManageSubjects.every((subject) =>
      selectedSubjectIds.has(subject.id),
    );

  useEffect(() => {
    if (isSubjectManagerOpen) subjectSearchInputRef.current?.focus();
  }, [isSubjectManagerOpen]);

  useEffect(() => {
    if (
      !isRangeSelectionMode ||
      !rangeSelectionStartId ||
      manageSubjectGroups.some((group) =>
        group.subjects.some((subject) => subject.id === rangeSelectionStartId),
      )
    ) {
      return;
    }
    setRangeSelectionStartId(null);
    setRangeSelectionStatus('시작 과목이 검색 결과에서 제외되었습니다. 시작 과목을 다시 선택하세요.');
  }, [isRangeSelectionMode, manageSubjectGroups, rangeSelectionStartId]);

  // --- Item CRUD handlers ---

  const updateItem = (
    id: string,
    field: keyof EvaluationItem,
    value: string,
  ) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        switch (field) {
          case 'name':
            return { ...item, name: value };
          case 'weight':
            return {
              ...item,
              weight: parseNumber(value, 0),
            };
          case 'max': {
            return {
              ...item,
              max: parseNumber(value, 100),
            };
          }
          case 'score':
            if (value.trim() === '') return { ...item, score: null };
            return {
              ...item,
              score: normalizeAcquiredScore(
                parseNumber(value, 0),
                item.max,
              ),
            };
          default:
            return item;
        }
      }),
    );
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        name: `평가 항목 ${prev.length + 1}`,
        weight: 10,
        max: 100,
        score: null,
      },
    ]);
  };

  const removeItem = (id: string) => {
    if (items.length <= 1) {
      alert('최소 하나의 평가 항목은 존재해야 합니다.');
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const applyItemPreset = (preset: (typeof itemPresets)[number]) => {
    setActiveItemPresetId(preset.id);
    setTargetScore(preset.id === 'arts' ? 80 : 90);
    setSelectedSubjectId('');
    setItems(
      preset.items.map((item) => ({
        ...item,
        id: `${item.id}-${Date.now()}`,
      })),
    );
  };

  const saveSubject = () => {
    const trimmedName = subjectName.trim();
    if (!trimmedName) {
      alert('저장할 과목명을 입력하세요.');
      return;
    }

    const selectedSubject = selectedSubjectId
      ? savedSubjects.find((subject) => subject.id === selectedSubjectId)
      : undefined;
    const duplicateNameSubject = savedSubjects.find(
      (subject) =>
        subject.name === trimmedName && subject.id !== selectedSubjectId,
    );

    if (!selectedSubject && duplicateNameSubject) {
      alert(
        '같은 이름의 과목이 이미 있습니다. 기존 과목을 수정하려면 해당 과목을 선택하고, 새 과목이면 다른 이름으로 저장하세요.',
      );
      return;
    }

    const subjectToSave: SavedSubject = {
      id: selectedSubject?.id ?? Date.now().toString(),
      name: trimmedName,
      grade: subjectGrade,
      semester: subjectSemester,
      items,
      targetScore,
      activeItemPresetId,
    };
    const nextSubjects = selectedSubject
      ? savedSubjects.map((subject) =>
          subject.id === selectedSubject.id ? subjectToSave : subject,
        )
      : [...savedSubjects, subjectToSave];

    setSavedSubjects(nextSubjects);
    setSelectedSubjectId(subjectToSave.id);
    persistSavedSubjects(nextSubjects);
  };

  const startNewSubject = () => {
    setSelectedSubjectId('');
    setSubjectName('');
  };

  const cancelRangeSelection = () => {
    setIsRangeSelectionMode(false);
    setRangeSelectionStartId(null);
    setRangeSelectionStatus('');
  };

  const toggleRangeSelectionMode = () => {
    if (isRangeSelectionMode) {
      cancelRangeSelection();
      return;
    }
    setIsRangeSelectionMode(true);
    setRangeSelectionStartId(null);
    setRangeSelectionStatus('범위의 시작 과목을 체크하세요.');
  };

  const selectRangeEndpoint = (id: string) => {
    const visibleIds = manageSubjectGroups.flatMap((group) =>
      group.subjects.map((subject) => subject.id),
    );
    const subject = filteredManageSubjects.find((item) => item.id === id);

    if (!rangeSelectionStartId) {
      setRangeSelectionStartId(id);
      setSelectedSubjectIds((current) => new Set(current).add(id));
      lastSelectedSubjectIdRef.current = id;
      setRangeSelectionStatus(
        `시작 과목: ${subject?.name ?? '선택됨'}. 범위의 끝 과목을 체크하세요.`,
      );
      return;
    }

    const startIndex = visibleIds.indexOf(rangeSelectionStartId);
    const endIndex = visibleIds.indexOf(id);
    if (startIndex < 0 || endIndex < 0) {
      setRangeSelectionStartId(id);
      setSelectedSubjectIds((current) => new Set(current).add(id));
      lastSelectedSubjectIdRef.current = id;
      setRangeSelectionStatus(
        `시작 과목: ${subject?.name ?? '선택됨'}. 범위의 끝 과목을 체크하세요.`,
      );
      return;
    }

    const start = Math.min(startIndex, endIndex);
    const end = Math.max(startIndex, endIndex);
    const rangeIds = visibleIds.slice(start, end + 1);
    setSelectedSubjectIds((current) => {
      const next = new Set(current);
      rangeIds.forEach((rangeId) => next.add(rangeId));
      return next;
    });
    lastSelectedSubjectIdRef.current = id;
    setRangeSelectionStartId(null);
    setIsRangeSelectionMode(false);
    setRangeSelectionStatus(`${rangeIds.length}개 과목을 범위 선택했습니다.`);
  };

  const closeSubjectManager = () => {
    setIsSubjectManagerOpen(false);
    setSelectedSubjectIds(new Set());
    lastSelectedSubjectIdRef.current = null;
    cancelRangeSelection();
    manageSubjectsButtonRef.current?.focus();
  };

  const toggleVisibleSubjectSelection = () => {
    lastSelectedSubjectIdRef.current = null;
    cancelRangeSelection();
    setSelectedSubjectIds((current) => {
      const next = new Set(current);
      if (allVisibleSubjectsSelected) {
        filteredManageSubjects.forEach((subject) => next.delete(subject.id));
      } else {
        filteredManageSubjects.forEach((subject) => next.add(subject.id));
      }
      return next;
    });
  };

  const toggleSubjectGroupSelection = (ids: string[]) => {
    lastSelectedSubjectIdRef.current = null;
    cancelRangeSelection();
    setSelectedSubjectIds((current) => {
      const shouldSelect = !ids.every((id) => current.has(id));
      const next = new Set(current);
      ids.forEach((id) => {
        if (shouldSelect) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  };

  const toggleSubjectSelection = (
    id: string,
    checked: boolean,
    extendRange: boolean,
  ) => {
    setRangeSelectionStatus('');
    const visibleIds = manageSubjectGroups.flatMap((group) =>
      group.subjects.map((subject) => subject.id),
    );
    const anchorIndex = visibleIds.indexOf(lastSelectedSubjectIdRef.current ?? '');
    const targetIndex = visibleIds.indexOf(id);

    setSelectedSubjectIds((current) => {
      const next = new Set(current);
      if (extendRange && anchorIndex >= 0 && targetIndex >= 0) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        visibleIds.slice(start, end + 1).forEach((rangeId) => {
          if (checked) next.add(rangeId);
          else next.delete(rangeId);
        });
      } else if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
    lastSelectedSubjectIdRef.current = id;
  };

  const reclassifySelectedSubjects = () => {
    if (selectedSubjectIds.size === 0 || (!bulkGrade && !bulkSemester)) return;
    cancelRangeSelection();

    const nextSubjects = savedSubjects.map((subject) => {
      if (!selectedSubjectIds.has(subject.id)) return subject;
      return {
        ...subject,
        grade:
          bulkGrade === ''
            ? subject.grade
            : bulkGrade === 'unclassified'
              ? null
              : (Number(bulkGrade) as GradeLevel),
        semester:
          bulkSemester === ''
            ? subject.semester
            : bulkSemester === 'unclassified'
              ? null
              : (Number(bulkSemester) as Semester),
      };
    });

    const editedSubject = nextSubjects.find(
      (subject) => subject.id === selectedSubjectId,
    );
    if (editedSubject && selectedSubjectIds.has(editedSubject.id)) {
      setSubjectGrade(editedSubject.grade);
      setSubjectSemester(editedSubject.semester);
    }
    setSavedSubjects(nextSubjects);
    persistSavedSubjects(nextSubjects);
    setSelectedSubjectIds(new Set());
    lastSelectedSubjectIdRef.current = null;
    setBulkGrade('');
    setBulkSemester('');
  };

  const deleteSelectedSubjects = () => {
    const idsToDelete = new Set(
      savedSubjects
        .filter((subject) => selectedSubjectIds.has(subject.id))
        .map((subject) => subject.id),
    );
    if (idsToDelete.size === 0) return;
    if (!window.confirm(`선택한 ${idsToDelete.size}개 과목을 삭제할까요?`)) return;
    cancelRangeSelection();

    const nextSubjects = savedSubjects.filter(
      (subject) => !idsToDelete.has(subject.id),
    );
    if (idsToDelete.has(selectedSubjectId)) {
      setSelectedSubjectId('');
      setSubjectName('');
    }
    setSavedSubjects(nextSubjects);
    setSelectedSubjectIds(new Set());
    persistSavedSubjects(nextSubjects);
  };

  const applyImportedSubjects = (
    importedSubjects: SavedSubject[],
    mode: 'replace' | 'merge',
  ) => {
    cancelRangeSelection();
    setSelectedSubjectIds(new Set());
    const nextSubjects =
      mode === 'replace'
        ? mergeSavedSubjects([], importedSubjects)
        : mergeSavedSubjects(savedSubjects, importedSubjects);

    setSavedSubjects(nextSubjects);
    setSelectedSubjectId('');
    setSubjectName('');
    setSubjectGrade(null);
    setSubjectSemester(null);
    setPendingImportedSubjects(null);
    setImportNotice(
      `${importedSubjects.length}개 과목을 ${mode === 'replace' ? '불러왔습니다' : '합쳤습니다'}.`,
    );
    persistSavedSubjects(nextSubjects);
  };

  const exportSubjectsToFile = () => {
    if (savedSubjects.length === 0) {
      alert('내보낼 저장 과목이 없습니다.');
      return;
    }

    const payload: SavedSubjectsFile = {
      app: 'score-calculator',
      version: 1,
      exportedAt: new Date().toISOString(),
      subjects: savedSubjects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = savedSubjectsFileName;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const openImportFileDialog = () => {
    importFileInputRef.current?.click();
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const importedSubjects = parseSavedSubjectsPayload(JSON.parse(text));

      if (importedSubjects.length === 0) {
        alert('불러올 수 있는 과목 데이터가 없습니다.');
        return;
      }

      setImportNotice('');
      if (savedSubjects.length > 0) {
        setPendingImportedSubjects(importedSubjects);
        return;
      }

      applyImportedSubjects(importedSubjects, 'replace');
    } catch {
      alert('JSON 파일을 읽지 못했습니다. 내보낸 과목 파일인지 확인하세요.');
    }
  };

  const loadSubject = (id: string) => {
    setSelectedSubjectId(id);
    const subject = savedSubjects.find((item) => item.id === id);
    if (!subject) {
      setSubjectName('');
      setSubjectGrade(null);
      setSubjectSemester(null);
      return;
    }

    setSubjectName(subject.name);
    setSubjectGrade(subject.grade);
    setSubjectSemester(subject.semester);
    setItems(subject.items);
    setTargetScore(subject.targetScore);
    setActiveItemPresetId(subject.activeItemPresetId);
  };

  const deleteSubject = () => {
    if (!selectedSubjectId) return;
    const nextSubjects = savedSubjects.filter(
      (subject) => subject.id !== selectedSubjectId,
    );
    setSavedSubjects(nextSubjects);
    setSelectedSubjectId('');
    setSubjectName('');
    persistSavedSubjects(nextSubjects);
  };

  // Weight status bar state
  const weightBarWidth = `${Math.max(0, Math.min(totalWeight, 100))}%`;
  const weightExcess = totalWeight > 100;
  let weightWarningText: string;
  let weightWarningClass: string;
  if (totalWeight > 100) {
    weightWarningText = `반영 비율의 합(${totalWeight}%)이 100%를 초과합니다.`;
    weightWarningClass = 'warning-text error';
  } else if (totalWeight < 100) {
    weightWarningText = `반영 비율의 합(${totalWeight}%)이 100%보다 부족합니다.`;
    weightWarningClass = 'warning-text';
  } else {
    weightWarningText = '반영 비율의 합이 100%로 완벽합니다!';
    weightWarningClass = 'warning-text success';
  }

  // Resolve the result icon component
  const ResultIcon = iconMap[result.iconName];
  const currentTargetPresets =
    activeItemPresetId === 'arts' ? artsTargetPresets : standardTargetPresets;

  return (
    <>
      {/* Decorative background blobs */}
      <div className="background-decor">
        <div className="blob blob-1" />
        <div className="blob blob-2" />
        <div className="blob blob-3" />
      </div>

      {/* Header */}
      <header className="app-header">
        <div className="logo">
          <Calculator />
          <h1>
            Target <span>Score</span>
          </h1>
        </div>
        <div className="header-actions">
          <button
            id="theme-toggle"
            className="icon-btn"
            aria-label="테마 전환"
            title="화면 테마 변경"
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="app-container">
        {/* Left Column: Inputs */}
        <section className="card input-section">
          <div className="card-header">
            <div className="card-title">
              <ListTodo />
              <h2>평가 항목 및 반영 비율</h2>
            </div>
            <button
              id="add-item-btn"
              className="btn btn-secondary"
              onClick={addItem}
            >
              <Plus /> 항목 추가
            </button>
          </div>

          <p className="section-desc">
            각 평가 항목의 반영 비율(%)과 만점 기준을 적고, 획득한 점수를
            입력하세요. <br />
            <strong>
              목표 점수를 구하려는 항목 하나만 빈칸(또는 비워둠)으로
              남겨두세요.
            </strong>
          </p>

          <form id="calculator-form" onSubmit={(e) => e.preventDefault()}>
            <div className="subject-manager">
              <div className="subject-manager-heading">
                <div className="subject-manager-label">
                  <BookOpen />
                  <span>과목 저장</span>
                </div>
                <button
                  ref={manageSubjectsButtonRef}
                  type="button"
                  className="btn btn-secondary subject-manage-btn"
                  onClick={() => setIsSubjectManagerOpen(true)}
                >
                  <ListTodo /> 과목 관리 ({savedSubjects.length})
                </button>
              </div>
              <div className="subject-controls">
                <label className="subject-field">
                  <span>저장된 과목</span>
                  <select
                    value={selectedSubjectId}
                    onChange={(e) => loadSubject(e.target.value)}
                  >
                    <option value="">과목 선택</option>
                    {savedSubjectGroups.map((group) => (
                      <optgroup key={group.key} label={group.label}>
                        {group.subjects.map((subject) => (
                          <option key={subject.id} value={subject.id}>
                            {subject.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="subject-field">
                  <span>과목명</span>
                  <input
                    type="text"
                    value={subjectName}
                    placeholder="예) 수학, 체육"
                    onChange={(e) => setSubjectName(e.target.value)}
                  />
                </label>
                <label className="subject-field">
                  <span>학년</span>
                  <select
                    value={subjectGrade ?? ''}
                    onChange={(e) =>
                      setSubjectGrade(
                        parseGradeLevel(
                          e.target.value === '' ? null : Number(e.target.value),
                        ),
                      )
                    }
                  >
                    <option value="">미분류</option>
                    <option value="1">1학년</option>
                    <option value="2">2학년</option>
                    <option value="3">3학년</option>
                  </select>
                </label>
                <label className="subject-field">
                  <span>학기</span>
                  <select
                    value={subjectSemester ?? ''}
                    onChange={(e) =>
                      setSubjectSemester(
                        parseSemester(
                          e.target.value === '' ? null : Number(e.target.value),
                        ),
                      )
                    }
                  >
                    <option value="">미분류</option>
                    <option value="1">1학기</option>
                    <option value="2">2학기</option>
                  </select>
                </label>
                <div className="subject-actions">
                  <button
                    type="button"
                    className="btn btn-secondary subject-new-btn"
                    onClick={startNewSubject}
                  >
                    <Plus /> 과목 추가
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary subject-save-btn"
                    onClick={saveSubject}
                  >
                    <Save /> 저장
                  </button>
                  <button
                    type="button"
                    className="btn-icon-only btn-danger subject-delete-btn"
                    title="저장된 과목 삭제"
                    disabled={!selectedSubjectId}
                    onClick={deleteSubject}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
              <div className="subject-file-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={exportSubjectsToFile}
                >
                  <Download /> 파일 저장
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={openImportFileDialog}
                >
                  <Upload /> 파일 불러오기
                </button>
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="visually-hidden"
                  onChange={handleImportFile}
                />
              </div>
              {pendingImportedSubjects && (
                <div className="subject-import-choice">
                  <span>
                    {pendingImportedSubjects.length}개 과목을 어떻게
                    불러올까요?
                  </span>
                  <div className="subject-import-buttons">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        applyImportedSubjects(pendingImportedSubjects, 'replace')
                      }
                    >
                      덮어쓰기
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        applyImportedSubjects(pendingImportedSubjects, 'merge')
                      }
                    >
                      합치기
                    </button>
                    <button
                      type="button"
                      className="btn-icon-only"
                      title="불러오기 취소"
                      onClick={() => setPendingImportedSubjects(null)}
                    >
                      취소
                    </button>
                  </div>
                </div>
              )}
              {importNotice && (
                <p className="subject-import-notice">{importNotice}</p>
              )}
            </div>

            {isSubjectManagerOpen && (
              <div
                className="subject-manager-backdrop"
                tabIndex={-1}
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) closeSubjectManager();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') closeSubjectManager();
                  if (event.key !== 'Tab') return;

                  const focusableElements =
                    event.currentTarget.querySelectorAll<HTMLElement>(
                      'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
                    );
                  const firstElement = focusableElements[0];
                  const lastElement =
                    focusableElements[focusableElements.length - 1];

                  if (
                    event.shiftKey &&
                    firstElement &&
                    document.activeElement === firstElement
                  ) {
                    event.preventDefault();
                    lastElement?.focus();
                  } else if (
                    !event.shiftKey &&
                    lastElement &&
                    document.activeElement === lastElement
                  ) {
                    event.preventDefault();
                    firstElement?.focus();
                  }
                }}
              >
                <section
                  className="subject-manager-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="subject-manager-title"
                >
                  <header className="subject-dialog-header">
                    <div>
                      <h2 id="subject-manager-title">저장 과목 관리</h2>
                      <p>{savedSubjects.length}개 과목</p>
                    </div>
                    <button
                      type="button"
                      className="btn-icon-only subject-dialog-close"
                      aria-label="과목 관리 닫기"
                      onClick={closeSubjectManager}
                    >
                      <X />
                    </button>
                  </header>

                  <div className="subject-manager-filters">
                    <label className="subject-search-field">
                      <span>과목 검색</span>
                      <span className="subject-search-input">
                        <Search aria-hidden="true" />
                        <input
                          ref={subjectSearchInputRef}
                          type="search"
                          value={subjectSearch}
                          placeholder="과목명 검색"
                          onChange={(event) => setSubjectSearch(event.target.value)}
                        />
                      </span>
                    </label>
                    <label className="subject-field">
                      <span>학년 필터</span>
                      <select
                        value={gradeFilter}
                        onChange={(event) => setGradeFilter(event.target.value)}
                      >
                        <option value="all">모든 학년</option>
                        <option value="1">1학년</option>
                        <option value="2">2학년</option>
                        <option value="3">3학년</option>
                        <option value="unclassified">미분류</option>
                      </select>
                    </label>
                    <label className="subject-field">
                      <span>학기 필터</span>
                      <select
                        value={semesterFilter}
                        onChange={(event) => setSemesterFilter(event.target.value)}
                      >
                        <option value="all">모든 학기</option>
                        <option value="1">1학기</option>
                        <option value="2">2학기</option>
                        <option value="unclassified">미분류</option>
                      </select>
                    </label>
                  </div>

                  <div className="subject-selection-toolbar">
                    <label className="subject-select-all">
                      <input
                        type="checkbox"
                        checked={allVisibleSubjectsSelected}
                        disabled={filteredManageSubjects.length === 0}
                        onChange={toggleVisibleSubjectSelection}
                      />
                      <span>현재 결과 전체 선택</span>
                    </label>
                    <div className="subject-bulk-actions">
                      <button
                        type="button"
                        className="btn btn-secondary subject-range-select-btn"
                        aria-pressed={isRangeSelectionMode}
                        onClick={toggleRangeSelectionMode}
                      >
                        {isRangeSelectionMode ? '범위 선택 취소' : '범위 선택'}
                      </button>
                      <span>{selectedSubjectIds.size}개 선택</span>
                      <button
                        type="button"
                        className="btn btn-danger subject-bulk-delete-btn"
                        disabled={selectedSubjectIds.size === 0}
                        onClick={deleteSelectedSubjects}
                      >
                        <Trash2 /> 선택 삭제
                      </button>
                    </div>
                  </div>

                  {rangeSelectionStatus && (
                    <p
                      className={`subject-range-selection-status${
                        isRangeSelectionMode ? ' is-active' : ''
                      }`}
                      role="status"
                      aria-live="polite"
                    >
                      {rangeSelectionStatus}
                    </p>
                  )}

                  {selectedSubjectIds.size > 0 && (
                    <div className="subject-reclassify-toolbar">
                      <label className="subject-field">
                        <span>학년 재분류</span>
                        <select
                          value={bulkGrade}
                          onChange={(event) => setBulkGrade(event.target.value)}
                        >
                          <option value="">변경 안 함</option>
                          <option value="unclassified">미분류</option>
                          <option value="1">1학년</option>
                          <option value="2">2학년</option>
                          <option value="3">3학년</option>
                        </select>
                      </label>
                      <label className="subject-field">
                        <span>학기 재분류</span>
                        <select
                          value={bulkSemester}
                          onChange={(event) =>
                            setBulkSemester(event.target.value)
                          }
                        >
                          <option value="">변경 안 함</option>
                          <option value="unclassified">미분류</option>
                          <option value="1">1학기</option>
                          <option value="2">2학기</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary subject-reclassify-btn"
                        disabled={!bulkGrade && !bulkSemester}
                        onClick={reclassifySelectedSubjects}
                      >
                        분류 변경 적용
                      </button>
                    </div>
                  )}

                  <div className="subject-manager-list">
                    {manageSubjectGroups.length > 0 ? (
                      manageSubjectGroups.map((group) => {
                        const groupSubjectIds = group.subjects.map(
                          (subject) => subject.id,
                        );
                        const allGroupSubjectsSelected =
                          groupSubjectIds.length > 0 &&
                          groupSubjectIds.every((id) =>
                            selectedSubjectIds.has(id),
                          );

                        return (
                          <section className="subject-group" key={group.key}>
                            <div className="subject-group-header">
                              <h3>
                                {group.label}
                                <span>{group.subjects.length}개</span>
                              </h3>
                              <label className="subject-group-select-all">
                                <input
                                  type="checkbox"
                                  checked={allGroupSubjectsSelected}
                                  aria-label={`${group.label} 과목 전체 선택`}
                                  onChange={() =>
                                    toggleSubjectGroupSelection(groupSubjectIds)
                                  }
                                />
                                분류 범위 전체 선택
                              </label>
                            </div>
                            <ul>
                              {group.subjects.map((subject) => (
                                <li className="subject-manage-row" key={subject.id}>
                                  <label className="subject-row-checkbox">
                                    <input
                                      type="checkbox"
                                      checked={selectedSubjectIds.has(subject.id)}
                                      aria-label={`${subject.name} 선택`}
                                      onClick={(event) => {
                                        shiftSelectionModifierRef.current =
                                          event.shiftKey;
                                      }}
                                      onChange={(event) => {
                                        if (isRangeSelectionMode) {
                                          selectRangeEndpoint(subject.id);
                                        } else {
                                          toggleSubjectSelection(
                                            subject.id,
                                            event.currentTarget.checked,
                                            shiftSelectionModifierRef.current,
                                          );
                                        }
                                        shiftSelectionModifierRef.current = false;
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    className="subject-load-button"
                                    onClick={() => {
                                      loadSubject(subject.id);
                                      closeSubjectManager();
                                    }}
                                  >
                                    <span>{subject.name}</span>
                                    <small>
                                      {subject.items.length}개 평가 항목
                                    </small>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        );
                      })
                    ) : (
                      <p className="subject-empty-state">
                        {savedSubjects.length === 0
                          ? '저장된 과목이 없습니다.'
                          : '조건에 맞는 과목이 없습니다.'}
                      </p>
                    )}
                  </div>

                  <footer className="subject-dialog-footer">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={closeSubjectManager}
                    >
                      닫기
                    </button>
                  </footer>
                </section>
              </div>
            )}

            <div className="item-presets">
              <div className="item-presets-label">
                <ClipboardList />
                <span>항목 프리셋</span>
              </div>
              <div className="item-presets-row">
                {itemPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={`item-preset-btn${activeItemPresetId === preset.id ? ' active' : ''}`}
                    title={preset.description}
                    onClick={() => applyItemPreset(preset)}
                  >
                    <span>{preset.label}</span>
                    <small>{preset.description}</small>
                  </button>
                ))}
              </div>
            </div>

            <div id="evaluation-items-list" className="items-list">
              {items.map((item) => {
                const isTarget = emptyItemIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`item-row${isTarget ? ' is-target' : ''}`}
                    data-id={item.id}
                  >
                    <div className="input-group">
                      <label>평가 항목 명칭</label>
                      <input
                        type="text"
                        className="item-name"
                        value={item.name}
                        placeholder="예) 중간고사"
                        onChange={(e) =>
                          updateItem(item.id, 'name', e.target.value)
                        }
                      />
                    </div>
                    <div className="input-group">
                      <label>반영 비율 (%)</label>
                      <input
                        type="number"
                        className="item-weight"
                        value={item.weight === 0 ? '' : item.weight}
                        placeholder="0"
                        onChange={(e) =>
                          updateItem(item.id, 'weight', e.target.value)
                        }
                      />
                    </div>
                    <div className="input-group">
                      <label>만점 기준 (점)</label>
                      <input
                        type="number"
                        className="item-max"
                        value={item.max}
                        placeholder="100"
                        onChange={(e) =>
                          updateItem(item.id, 'max', e.target.value)
                        }
                      />
                    </div>
                    <div className="input-group">
                      <label>획득 점수</label>
                      <input
                        type="number"
                        className={`item-score${isTarget ? ' empty-highlight' : ''}`}
                        value={item.score ?? ''}
                        step="1"
                        placeholder="X (비워둠)"
                        onChange={(e) =>
                          updateItem(item.id, 'score', e.target.value)
                        }
                      />
                    </div>
                    <div
                      className="input-group"
                      style={{
                        justifyContent: 'flex-end',
                        paddingTop: '15px',
                      }}
                    >
                      <button
                        type="button"
                        className="btn-icon-only btn-danger delete-item-btn"
                        title="항목 삭제"
                        onClick={() => removeItem(item.id)}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Weight status bar */}
            <div className="weight-status-container">
              <div className="weight-status-bar-bg">
                <div
                  id="weight-progress"
                  className={`weight-status-bar-fill${weightExcess ? ' excess' : ''}`}
                  style={{ width: weightBarWidth }}
                />
              </div>
              <div className="weight-status-text">
                <span>
                  반영 비율 합계:{' '}
                  <strong id="total-weight-display">{totalWeight}</strong>%
                </span>
                <span id="weight-warning-msg" className={weightWarningClass}>
                  {weightWarningText}
                </span>
              </div>
            </div>
          </form>
        </section>

        {/* Right Column: Results & Simulation */}
        <section className="card result-section">
          <div className="card-header">
            <div className="card-title">
              <TrendingUp />
              <h2>목표 시뮬레이션</h2>
            </div>
          </div>

          {/* Target Score Input Card */}
          <div className="target-card">
            <div className="target-input-row">
              <label htmlFor="target-score">목표 최종 점수</label>
              <div className="target-input-wrapper">
                <input
                  type="number"
                  id="target-score"
                  step={0.1}
                  value={targetScore}
                  onChange={(e) => setTargetScore(parseNumber(e.target.value, 0))}
                />
                <span className="unit">점</span>
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="presets-row">
              {currentTargetPresets.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`preset-btn${targetScore === preset.value ? ' active' : ''}`}
                  onClick={() => setTargetScore(preset.value)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Main Result Output */}
          <div
            id="result-output-card"
            className={`result-card state-${result.state}`}
          >
            <div className="result-status-icon">
              <ResultIcon />
            </div>
            <div className="result-details">
              <h3 id="result-title">{result.title}</h3>
              <p id="result-message">
                {result.message.map(renderMessagePart)}
              </p>
            </div>
          </div>

          {/* Visual Progress Visualization */}
          <div className="visualizer-container">
            <h3>점수 구성 및 확보 현황</h3>

            {/* Horizontal Stacked Bar */}
            <div className="stacked-bar">
              <div
                id="bar-secured"
                className="bar-segment bar-secured"
                style={{ width: `${result.barSecuredPct}%` }}
                data-tooltip={result.barSecuredTooltip}
              />
              <div
                id="bar-required"
                className="bar-segment bar-required"
                style={{ width: `${result.barRequiredPct}%` }}
                data-tooltip={result.barRequiredTooltip}
              />
              <div
                id="bar-remaining"
                className="bar-segment bar-remaining"
                style={{ width: `${result.barRemainingPct}%` }}
                data-tooltip={result.barRemainingTooltip}
              />
            </div>

            {/* Legend */}
            <div className="legend-row">
              <div className="legend-item">
                <span className="legend-color secured" />
                <span className="legend-label">
                  이미 확보한 점수:{' '}
                  <strong id="secured-points-display">
                    {result.securedScore}
                  </strong>
                  점
                </span>
              </div>
              <div className="legend-item">
                <span className="legend-color required" />
                <span className="legend-label">
                  달성에 필요한 점수 기여도:{' '}
                  <strong id="required-contrib-display">
                    {result.requiredContrib}
                  </strong>
                  점
                </span>
              </div>
              <div className="legend-item" id="max-achievable-container">
                <span className="legend-color max-achievable" />
                <span className="legend-label">
                  최대 달성 가능 점수:{' '}
                  <strong id="max-possible-display">
                    {result.maxPossibleScore}
                  </strong>
                  점
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="app-footer">
        <p>&copy; 2026 성적 커트라인 시뮬레이터. GitHub Pages 호스팅 지원.</p>
        <p>수행평가와 시험 점수를 자유롭게 입력하고 시뮬레이션하세요.</p>
        <p>
          <a
            className="feedback-link"
            href="https://forms.gle/Y9tYsbTbeitMrkuX9"
            target="_blank"
            rel="noreferrer"
          >
            버그·건의 제보 <ExternalLink aria-hidden="true" />
          </a>
        </p>
      </footer>
    </>
  );
}

export default App;
