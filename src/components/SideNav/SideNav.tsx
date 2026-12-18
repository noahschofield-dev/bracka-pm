import { NavLink } from 'react-router'
import ProjectSwitcher from '../../features/projects/ProjectSwitcher'
import { useNavProject } from '../../features/projects/useNavProject'
import { sideNavItems } from './SideNavData'
import './SideNav.scss'

interface SideNavProps {
  open: boolean
}

export default function SideNav({ open }: SideNavProps) {
  const project = useNavProject()
  return (
    <nav className={`side-nav${open ? '' : ' side-nav--hidden'}`} aria-label="Main">
      <ProjectSwitcher />
      <ul className="side-nav__list">
        {sideNavItems(project?.key ?? null).map((item) => (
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
