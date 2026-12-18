import PageHeader from '../components/PageHeader/PageHeader'
import { useSession } from '../lib/auth-client'

// Placeholder for the signed-in home page. Replace with the real dashboard.
export default function HomePage() {
  const { data: session } = useSession()

  return (
    <>
      <PageHeader title="Home" />
      <p>Welcome, {session?.user.name}.</p>
    </>
  )
}
