import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import BookShell from './BookShell.jsx'
import LegalDocument from '../../components/LegalDocument.jsx'
import { bookingApi } from './bookingApi.js'

const TITLES = { privacy: 'Privacy Policy', terms: 'Terms of Service' }

/** /book/privacy and /book/terms — the salon's documents, from the booking API. */
export default function LegalPage({ doc }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    bookingApi('legal', { doc })
      .then(d => { if (live) { setData(d); setError('') } })
      .catch(err => { if (live) setError(err.message) })
    return () => { live = false }
  }, [doc])

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/book'))

  return (
    <BookShell salonName={data?.salonName} title={TITLES[doc]} onBack={back} brand={data?.brand} gtmId={data?.tracking?.gtmId}>
      {error ? <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>
        : !data ? <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>
          : (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
              <LegalDocument doc={data.doc} />
            </div>
          )}
    </BookShell>
  )
}
