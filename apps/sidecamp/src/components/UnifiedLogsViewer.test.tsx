import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { UnifiedLogsViewer } from './UnifiedLogsViewer';

describe('UnifiedLogsViewer Component', () => {
  it('renders empty state when there are no logs', () => {
    render(
      <UnifiedLogsViewer
        libraryLogs={[]}
        dlLogs={[]}
        onClearCategory={() => {}}
      />
    );
    expect(screen.getByText('No logs recorded in this category...')).toBeInTheDocument();
    expect(screen.getByText('All (0)')).toBeInTheDocument();
  });

  it('renders and displays counts for all categories', () => {
    const libraryLogs = ['[Library] Tag title updated: Cieli neri'];
    const dlLogs = ['[Library] Tag title updated: Cieli neri', '[Soulseek] Download complete: Track.mp3'];

    render(
      <UnifiedLogsViewer
        libraryLogs={libraryLogs}
        dlLogs={dlLogs}
        onClearCategory={() => {}}
      />
    );

    expect(screen.getByText('All (2)')).toBeInTheDocument();
    expect(screen.getByText('Library (1)')).toBeInTheDocument();
    expect(screen.getByText('Downloads (1)')).toBeInTheDocument();

    // Default "all" tab displays all entries
    expect(screen.getByText('[Library] Tag title updated: Cieli neri')).toBeInTheDocument();
    expect(screen.getByText('[Soulseek] Download complete: Track.mp3')).toBeInTheDocument();
  });

  it('filters logs by clicking category tabs', () => {
    const libraryLogs = ['[Library] Tag title updated: Cieli neri'];
    const dlLogs = ['[Library] Tag title updated: Cieli neri', '[Soulseek] Download complete: Track.mp3'];

    render(
      <UnifiedLogsViewer
        libraryLogs={libraryLogs}
        dlLogs={dlLogs}
        onClearCategory={() => {}}
      />
    );

    // Click Library tab
    fireEvent.click(screen.getByText('Library (1)'));
    expect(screen.getByText('[Library] Tag title updated: Cieli neri')).toBeInTheDocument();
    expect(screen.queryByText('[Soulseek] Download complete: Track.mp3')).not.toBeInTheDocument();

    // Click Downloads tab
    fireEvent.click(screen.getByText('Downloads (1)'));
    expect(screen.getByText('[Soulseek] Download complete: Track.mp3')).toBeInTheDocument();
    expect(screen.queryByText('[Library] Tag title updated: Cieli neri')).not.toBeInTheDocument();
  });

  it('filters logs by search query', () => {
    const libraryLogs = ['[Library] Tag title updated: Cieli neri'];
    const dlLogs = ['[Library] Tag title updated: Cieli neri', '[Soulseek] Download complete: Track.mp3'];

    render(
      <UnifiedLogsViewer
        libraryLogs={libraryLogs}
        dlLogs={dlLogs}
        onClearCategory={() => {}}
      />
    );

    const searchInput = screen.getByPlaceholderText('Search logs...');
    fireEvent.change(searchInput, { target: { value: 'Soulseek' } });

    expect(screen.getByText('[Soulseek] Download complete: Track.mp3')).toBeInTheDocument();
    expect(screen.queryByText('[Library] Tag title updated: Cieli neri')).not.toBeInTheDocument();
  });

  it('calls onClearCategory with the active category', () => {
    const onClearCategory = vi.fn();

    render(
      <UnifiedLogsViewer
        libraryLogs={[]}
        dlLogs={['[Soulseek] Download complete: Track.mp3']}
        onClearCategory={onClearCategory}
      />
    );

    // Switch to the downloads tab and click Clear
    fireEvent.click(screen.getByText('Downloads (1)'));
    fireEvent.click(screen.getByText('Clear'));

    expect(onClearCategory).toHaveBeenCalledWith('downloads');
  });
});
