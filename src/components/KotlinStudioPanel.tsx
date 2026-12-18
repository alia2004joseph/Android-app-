import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderOpen, Search } from 'lucide-react';
import { ANDROID_PROJECT_FILES } from '../data/androidProjectFiles';
import { AndroidProjectFile } from '../types/alia';

interface KotlinStudioPanelProps {
  onDownloadZip: () => void;
  isExporting: boolean;
}

type CategoryFilter = 'all' | 'kotlin' | 'manifest' | 'gradle' | 'docs';

export const KotlinStudioPanel: React.FC<KotlinStudioPanelProps> = ({
  onDownloadZip,
  isExporting,
}) => {
  const [selectedPath, setSelectedPath] = useState<string>(ANDROID_PROJECT_FILES[0].path);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ANDROID_PROJECT_FILES.filter((file) => {
      const matchesCategory = categoryFilter === 'all' || file.category === categoryFilter;
      const matchesQuery =
        !q ||
        file.name.toLowerCase().includes(q) ||
        file.path.toLowerCase().includes(q) ||
        file.summary.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [categoryFilter, query]);

  const activeFile: AndroidProjectFile = useMemo(() => {
    return (
      ANDROID_PROJECT_FILES.find((f) => f.path === selectedPath) ??
      filteredFiles[0] ??
      ANDROID_PROJECT_FILES[0]
    );
  }, [selectedPath, filteredFiles]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      window.setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard blocked in restricted iframe; fallback ignored silently
    }
  };

  const lines = useMemo(() => activeFile.content.split('\n'), [activeFile.content]);

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-[#261D40] bg-[#120C22]">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#261D40] px-5 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#F3F0FF]">
            Kotlin &amp; Jetpack Compose Android Project
          </h2>
          <p className="mt-0.5 text-xs text-[#A69CC4]">
            Package com.alia.assistant · Min SDK 26 (Android 8.0+) · Sherpa-ONNX Pre-Roll + Vosk /
            On-Device Offline
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isExporting}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          {isExporting ? 'Packaging ZIP...' : 'Export Android Studio ZIP'}
        </button>
      </div>

      {/* Category Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#261D40] bg-[#0F0A1D] px-5 py-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#171128] p-1">
          {(
            [
              { id: 'all', label: 'All Files' },
              { id: 'kotlin', label: 'Kotlin' },
              { id: 'manifest', label: 'Manifest' },
              { id: 'gradle', label: 'Gradle & Signing' },
              { id: 'docs', label: 'Setup Guide' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === tab.id
                  ? 'bg-violet-600 text-white'
                  : 'text-[#A69CC4] hover:text-[#F3F0FF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A69CC4]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter Android files..."
            className="min-h-[36px] w-full rounded-lg border border-[#261D40] bg-[#171128] py-1.5 pr-3 pl-8 text-xs text-[#F3F0FF] placeholder-[#7B6F9C] focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Split Explorer: File List + Code Viewer */}
      <div className="grid min-h-[600px] grid-cols-1 lg:grid-cols-[260px_1fr]">
        {/* Left File Sidebar */}
        <aside className="border-b border-[#261D40] bg-[#0D0819] lg:border-r lg:border-b-0">
          <div className="flex items-center gap-2 border-b border-[#261D40] px-4 py-2.5 text-xs font-medium text-[#A69CC4]">
            <FolderOpen className="h-3.5 w-3.5 text-violet-400" />
            <span>{filteredFiles.length} project files</span>
          </div>
          <div className="max-h-[260px] overflow-y-auto divide-y divide-[#1D1533] lg:max-h-[600px]">
            {filteredFiles.length === 0 ? (
              <div className="p-4 text-xs text-[#A69CC4]">
                No files match &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filteredFiles.map((file) => {
                const isSelected = file.path === activeFile.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors ${
                      isSelected ? 'bg-[#1B1330] text-[#F3F0FF]' : 'text-[#A69CC4] hover:bg-[#140E24]'
                    }`}
                  >
                    <FileCode2
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isSelected ? 'text-violet-400' : 'text-[#6E6391]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#F3F0FF]">{file.name}</p>
                      <p className="truncate font-mono-tabular text-[10px] text-[#8E83B0]">
                        {file.path}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Code Viewer */}
        <div className="flex min-w-0 flex-col bg-[#090611]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#261D40] bg-[#120C22] px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono-tabular text-xs font-medium text-[#F3F0FF]">
                {activeFile.path}
              </p>
              <p className="mt-0.5 text-xs text-[#A69CC4]">{activeFile.summary}</p>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#261D40] bg-[#171128] px-3 py-1.5 text-xs font-medium text-[#F3F0FF] transition-colors hover:border-violet-500 whitespace-nowrap shrink-0"
            >
              {copiedPath === activeFile.path ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-violet-400" />
                  <span>Copy File</span>
                </>
              )}
            </button>
          </div>

          <div className="max-h-[560px] flex-1 overflow-auto p-4 font-mono-tabular text-xs leading-relaxed">
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index} className="hover:bg-[#171128]/60">
                    <td className="w-10 pr-4 text-right text-[11px] text-[#5C527A] select-none">
                      {index + 1}
                    </td>
                    <td className="whitespace-pre text-[#E5E0F5]">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
