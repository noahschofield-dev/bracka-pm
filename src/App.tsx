import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import ProtectedRoute from './auth/ProtectedRoute'
import Layout from './components/Layout/Layout'
import LegacyProjectRedirect from './features/projects/LegacyProjectRedirect'
import ProjectRoute from './features/projects/ProjectRoute'
import HomePage from './pages/HomePage'
import BoardPage from './pages/BoardPage'
import HierarchySchemesPage from './pages/HierarchySchemesPage'
import IssueHierarchyPage from './pages/IssueHierarchyPage'
import ListPage from './pages/ListPage'
import LoginPage from './pages/LoginPage'
import PreferencesPage from './pages/PreferencesPage'
import ProjectsPage from './pages/ProjectsPage'
import RegisterPage from './pages/RegisterPage'
import SectionsPage from './pages/SectionsPage'
import WorkflowPage from './pages/WorkflowPage'
import WorkflowsPage from './pages/WorkflowsPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        {/* Everything inside ProtectedRoute requires a signed-in user. */}
        <Route element={<ProtectedRoute />}>
          {/* Everything inside Layout gets the header and side navigation. */}
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            {/* The board and list live inside one project. */}
            <Route path="/p/:projectKey" element={<ProjectRoute />}>
              <Route index element={<Navigate to="board" replace />} />
              <Route path="board" element={<BoardPage />} />
              <Route path="list" element={<ListPage />} />
              <Route path="sections" element={<SectionsPage />} />
            </Route>
            {/* The old URLs go to the last-used project. */}
            <Route path="/boards" element={<LegacyProjectRedirect page="board" />} />
            <Route path="/list" element={<LegacyProjectRedirect page="list" />} />
            <Route path="/settings/preferences" element={<PreferencesPage />} />
            <Route path="/settings/hierarchy-schemes" element={<HierarchySchemesPage />} />
            <Route path="/settings/hierarchy-schemes/:schemeId" element={<IssueHierarchyPage />} />
            <Route path="/settings/workflows" element={<WorkflowsPage />} />
            <Route path="/settings/workflows/:workflowId" element={<WorkflowPage />} />
            <Route path="/settings/issue-hierarchy" element={<Navigate to="/settings/hierarchy-schemes" replace />} />
            <Route path="*" element={<p>Page not found</p>} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
