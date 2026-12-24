import type { AppSettings } from '../core/types'

interface SettingsModalProps {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
  onClose: () => void
  onReplay?: () => void
  onRestart?: () => void
}

export function SettingsModal({ settings, onChange, onClose, onReplay, onRestart }: SettingsModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2>Settings</h2>
        <label className="toggle-row">
          Sound
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(event) => onChange({ ...settings, soundEnabled: event.target.checked })}
          />
        </label>
        <label className="toggle-row">
          Haptics
          <input
            type="checkbox"
            checked={settings.hapticsEnabled}
            onChange={(event) => onChange({ ...settings, hapticsEnabled: event.target.checked })}
          />
        </label>
        <label className="toggle-row">
          Color-Blind Symbols
          <input
            type="checkbox"
            checked={settings.colorBlindSymbols}
            onChange={(event) => onChange({ ...settings, colorBlindSymbols: event.target.checked })}
          />
        </label>
        <p className="help">Symbols mark stacks and picture pixels so hues stay readable without relying on color alone.</p>
        <div className="overlay-actions">
          {onReplay && (
            <button className="primary" type="button" onClick={onReplay}>
              Replay
            </button>
          )}
          {onRestart && (
            <button className="secondary" type="button" onClick={onRestart}>
              Restart
            </button>
          )}
          <button className="secondary" type="button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
