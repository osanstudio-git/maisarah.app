import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/**
 * A view opened inside a page and kept in the address, so the browser's Back button
 * closes it. close() does the same as that button.
 */
export function useSubView(name: string) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  return {
    value: params.get(name) || '',
    open: (value: string) => setParams({ [name]: value }, { state: { fromPage: true } }),
    // Opened from a link or after a reload, there is no earlier step to go back to
    close: () => (location.state?.fromPage ? navigate(-1) : setParams({}, { replace: true })),
  };
}
