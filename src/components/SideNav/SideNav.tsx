import { NavLink } from 'react-router'
import { sideNavItems } from './SideNavData'
import './SideNav.scss'

interface SideNavProps {
  open: boolean
}

export default function SideNav({ open }: SideNavProps) {
  return (
    <nav className={`side-nav${open ? '' : ' side-nav--hidden'}`} aria-label="Main">
      <ul className="side-nav__list">
        {sideNavItems.map((item) => (
          <li key={item.link}>
            {/* `end` on "/" so Home is not active on every page */}
            <NavLink to={item.link} end={item.link === '/'} className="side-nav__row">
              <span className="side-nav__icon">{item.icon}</span>
              <span className="side-nav__title">{item.title}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
