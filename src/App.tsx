import { BrowserRouter, Route, Routes } from 'react-router'
import ProtectedRoute from './auth/ProtectedRoute'
import Layout from './components/Layout/Layout'
import HomePage from './pages/HomePage'
import BoardPage from './pages/BoardPage'
import IssueHierarchyPage from './pages/IssueHierarchyPage'
import ListPage from './pages/ListPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'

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
            <Route path="/boards" element={<BoardPage />} />
            <Route path="/list" element={<ListPage />} />
            <Route path="/settings/issue-hierarchy" element={<IssueHierarchyPage />} />
            <Route path="*" element={<p>Page not found</p>} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
