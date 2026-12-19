import { useState } from 'react'
import PageHeader from '../components/PageHeader/PageHeader'
import { applyPalette, PALETTES, readPalette, writePalette, type PaletteId } from '../features/preferences/palettes'
import './PreferencesPage.scss'

/** /settings/preferences: personal display settings. A choice applies and is saved straight away. */
export default function PreferencesPage() {
  const [selected, setSelected] = useState(readPalette)

  function choose(id: PaletteId) {
    setSelected(id)
    applyPalette(id)
    writePalette(id)
  }

  return (
    <div className="preferences-page">
      <PageHeader title="Preferences" />
      <fieldset className="preferences-page__palettes">
        <legend>Colour palette</legend>
        <p className="preferences-page__hint">Changes apply straight away and are remembered in this browser.</p>
        <div className="preferences-page__grid">
          {PALETTES.map((palette) => (
            <label key={palette.id} className="palette-option">
              {/* data-palette gives the preview that palette's colours, whatever the app is using. */}
              <span className="palette-option__preview" data-palette={palette.id} aria-hidden="true">
                <span className="palette-option__card">
                  <span className="palette-option__title">Aa</span>
                  <span className="palette-option__line" />
                  <span className="palette-option__accent" />
                </span>
              </span>
              <span className="palette-option__name">
                <input
                  type="radio"
                  name="palette"
                  value={palette.id}
                  checked={selected === palette.id}
                  onChange={() => choose(palette.id)}
                />
                {palette.name}
                {palette.dark && <span className="palette-option__badge">Dark</span>}
              </span>
              <span className="palette-option__description">{palette.description}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
