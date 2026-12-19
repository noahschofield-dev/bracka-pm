import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { BracketsSquareIcon, ListIcon, PaletteIcon, SignOutIcon } from '@phosphor-icons/react'
import { signOut, useSession } from '../../lib/auth-client'
import './Header.scss'

interface HeaderProps {
  onMenuClick: () => void
}

function initials(name: string | undefined) {
  const letters = (name ?? '').trim().split(/\s+/).map((part) => part[0]).join('')
  return letters.slice(0, 2).toUpperCase() || '?'
}

export default function Header({ onMenuClick }: HeaderProps) {
  const { data: session } = useSession()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close the user menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  function onPreferences() {
    setMenuOpen(false)
    navigate('/settings/preferences')
  }

  async function onSignOut() {
    setMenuOpen(false)
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <header className="site-header">
      <div className="site-header__content">
        <button
          className="site-header__menu-button"
          type="button"
          aria-label="Toggle side navigation"
          onClick={onMenuClick}
        >
          <ListIcon size={20} />
        </button>
        <div className="site-header__brand">
          <BracketsSquareIcon size={24} weight="fill" />
          <span>BRACKA</span>
        </div>

        <div className="header-profile" ref={menuRef}>
          <button
            className="header-profile__button"
            type="button"
            aria-label="User menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {initials(session?.user.name)}
          </button>
          {menuOpen && (
            <div className="header-profile__menu" role="menu">
              <p className="header-profile__email">{session?.user.email}</p>
              <button className="header-profile__item" type="button" role="menuitem" onClick={onPreferences}>
                <PaletteIcon size={16} />
                Preferences
              </button>
              <button className="header-profile__item" type="button" role="menuitem" onClick={onSignOut}>
                <SignOutIcon size={16} />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
