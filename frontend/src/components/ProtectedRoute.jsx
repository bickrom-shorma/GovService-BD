import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

function ProtectedRoute({ children, requireAdmin = false }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  if (loading) {
    return (
      <div className="container py-5 text-center">
        <p>{t('loading')}</p>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="container py-5 text-center">
        <h2>{t('accessDenied')}</h2>
        <p className="text-muted">{t('adminRequiredMsg')}</p>
        <Link to="/" className="btn btn-primary mt-2">
          {t('backToHome')}
        </Link>
      </div>
    );
  }

  return children;
}

export default ProtectedRoute;
