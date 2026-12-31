import { useEffect, useState } from 'react'

/** Slice a filtered list to 20 rows per view while keeping stats computed from the full list. */
export function usePagedRows<T>(rows: T[], perPage = 20) {
  const [page, setPage] = useState(1)
  const lastPage = Math.max(1, Math.ceil(rows.length / perPage))
  const currentPage = Math.min(page, lastPage)

  useEffect(() => {
    if (page > lastPage) setPage(lastPage)
  }, [page, lastPage])

  return {
    page: currentPage,
    lastPage,
    pagedRows: rows.slice((currentPage - 1) * perPage, currentPage * perPage),
    onPageChange: setPage,
  }
}
