import { useEffect, useState } from 'react';
import servicesData from '../data/services';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { apiRequest } from '../utils/api';
import './AdminDashboard.css';

const initialServiceForm = {
  service_key: '',
  category_id: Object.keys(servicesData)[0] || 'nid',
  service_name: '',
  estimated_cost: '',
  processing_time: '',
  official_link: '',
  overview: '',
  required_documents_text: '',
};

function AdminDashboard() {
  const { user: currentUser } = useAuth();
  const {
    t,
    categoryTitle,
    serviceName,
    translateMessage,
    feedbackTypeLabel,
    feedbackStatusLabel,
  } = useLanguage();

  const [activeTab, setActiveTab] = useState('Overview');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const [stats, setStats] = useState({
    totalUsers: 0,
    totalDocuments: 0,
    totalSavedServices: 0,
    totalFeedback: 0,
    pendingFeedback: 0,
    totalManagedServices: 0,
  });
  const [users, setUsers] = useState([]);
  const [feedbacks, setFeedbacks] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [managedServices, setManagedServices] = useState([]);

  const [serviceForm, setServiceForm] = useState(initialServiceForm);
  const [savingService, setSavingService] = useState(false);
  const [responseDrafts, setResponseDrafts] = useState({});

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest('/api/admin/stats'),
      apiRequest('/api/admin/users'),
      apiRequest('/api/admin/feedback'),
      apiRequest('/api/admin/documents'),
      apiRequest('/api/admin/services'),
    ])
      .then(([statsRes, usersRes, fbRes, docsRes, svcRes]) => {
        if (!active) return;
        if (statsRes?.stats) setStats(statsRes.stats);
        if (Array.isArray(usersRes?.users)) setUsers(usersRes.users);
        if (Array.isArray(fbRes?.feedbacks)) {
          setFeedbacks(fbRes.feedbacks);
          const drafts = {};
          fbRes.feedbacks.forEach((fb) => {
            drafts[fb.id] = fb.admin_response || '';
          });
          setResponseDrafts(drafts);
        }
        if (Array.isArray(docsRes?.documents)) setDocuments(docsRes.documents);
        if (Array.isArray(svcRes?.services)) setManagedServices(svcRes.services);
      })
      .catch((err) => {
        if (!active) return;
        setNotice({
          type: 'danger',
          raw: err.message,
          fallbackKey: 'adminLoadError',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleToggleRole = async (targetUser) => {
    setNotice(null);
    const nextRole = targetUser.role === 'admin' ? 'user' : 'admin';
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({ role: nextRole, is_active: targetUser.is_active }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, role: nextRole } : u))
      );
      setNotice({ type: 'success', key: 'adminUserUpdated' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminUserUpdateError',
      });
    }
  };

  const handleToggleActive = async (targetUser) => {
    setNotice(null);
    const nextActive = targetUser.is_active ? 0 : 1;
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({ role: targetUser.role, is_active: nextActive }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, is_active: nextActive } : u))
      );
      setNotice({ type: 'success', key: 'adminUserUpdated' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminUserUpdateError',
      });
    }
  };

  const handleFeedbackUpdate = async (fbId, nextStatus) => {
    setNotice(null);
    const adminResponse = responseDrafts[fbId] || '';
    try {
      await apiRequest(`/api/admin/feedback/${fbId}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus, admin_response: adminResponse }),
      });
      setFeedbacks((prev) =>
        prev.map((fb) =>
          fb.id === fbId
            ? { ...fb, status: nextStatus, admin_response: adminResponse }
            : fb
        )
      );
      setNotice({ type: 'success', key: 'adminFeedbackUpdated' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminFeedbackUpdateError',
      });
    }
  };

  const handleDeleteDocument = async (docId) => {
    setNotice(null);
    try {
      await apiRequest(`/api/admin/documents/${docId}`, { method: 'DELETE' });
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      setStats((prev) => ({
        ...prev,
        totalDocuments: Math.max(0, Number(prev.totalDocuments || 0) - 1),
      }));
      setNotice({ type: 'success', key: 'adminDocRemoved' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminDocRemoveError',
      });
    }
  };

  const handleServiceSubmit = async (e) => {
    e.preventDefault();
    setNotice(null);
    setSavingService(true);

    const selectedCategory = servicesData[serviceForm.category_id];
    const categoryName = selectedCategory?.title || serviceForm.category_id;
    const requiredDocuments = serviceForm.required_documents_text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    try {
      await apiRequest('/api/admin/services', {
        method: 'POST',
        body: JSON.stringify({
          service_key: serviceForm.service_key.trim(),
          category_id: serviceForm.category_id,
          category_name: categoryName,
          service_name: serviceForm.service_name.trim(),
          estimated_cost: serviceForm.estimated_cost.trim() || 'To be verified',
          processing_time: serviceForm.processing_time.trim() || 'To be verified',
          official_link: serviceForm.official_link.trim(),
          overview: serviceForm.overview.trim(),
          required_documents: requiredDocuments,
        }),
      });
      setServiceForm(initialServiceForm);
      const svcRes = await apiRequest('/api/admin/services');
      if (Array.isArray(svcRes?.services)) {
        setManagedServices(svcRes.services);
        setStats((prev) => ({ ...prev, totalManagedServices: svcRes.services.length }));
      }
      setNotice({ type: 'success', key: 'adminServiceSaved' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminServiceSaveError',
      });
    } finally {
      setSavingService(false);
    }
  };

  const handleDeleteManagedService = async (serviceKey) => {
    setNotice(null);
    try {
      await apiRequest(`/api/admin/services/${encodeURIComponent(serviceKey)}`, {
        method: 'DELETE',
      });
      setManagedServices((prev) => prev.filter((s) => s.service_key !== serviceKey));
      setStats((prev) => ({
        ...prev,
        totalManagedServices: Math.max(0, Number(prev.totalManagedServices || 0) - 1),
      }));
      setNotice({ type: 'success', key: 'adminServiceDeleted' });
    } catch (err) {
      setNotice({
        type: 'danger',
        raw: err.message,
        fallbackKey: 'adminServiceDeleteError',
      });
    }
  };

  const tabs = [
    { key: 'Overview', label: t('adminTabOverview') },
    { key: 'Users', label: t('adminTabUsers') },
    { key: 'Services', label: t('adminTabServices') },
    { key: 'Feedback', label: t('adminTabFeedback') },
    { key: 'Documents', label: t('adminTabDocuments') },
  ];

  return (
    <div className="admin-container">
      <div className="admin-header">
        <h1>{t('adminTitle')}</h1>
        <p>{t('adminSubtitle')}</p>
      </div>

      {notice && (
        <div
          className={`alert alert-${notice.type === 'danger' ? 'danger' : 'success'} py-2 px-3 mb-3`}
          role="alert"
        >
          {notice.key
            ? t(notice.key)
            : translateMessage(notice.raw, notice.fallbackKey)}
        </div>
      )}

      <div className="admin-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`admin-tab-btn ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p>{t('loading')}</p>
      ) : (
        <>
          {activeTab === 'Overview' && (
            <div className="admin-stats-grid">
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatTotalUsers')}</div>
                <p className="admin-stat-value">{stats.totalUsers}</p>
              </div>
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatUploadedDocs')}</div>
                <p className="admin-stat-value">{stats.totalDocuments}</p>
              </div>
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatSavedServices')}</div>
                <p className="admin-stat-value">{stats.totalSavedServices}</p>
              </div>
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatTotalFeedback')}</div>
                <p className="admin-stat-value">{stats.totalFeedback}</p>
              </div>
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatPendingFeedback')}</div>
                <p className="admin-stat-value">{stats.pendingFeedback}</p>
              </div>
              <div className="admin-stat-card">
                <div className="admin-stat-label">{t('adminStatManagedServices')}</div>
                <p className="admin-stat-value">{stats.totalManagedServices}</p>
              </div>
            </div>
          )}

          {activeTab === 'Users' && (
            <div className="admin-panel">
              <div className="table-responsive">
                <table className="table align-middle mb-0">
                  <thead>
                    <tr>
                      <th>{t('adminColId')}</th>
                      <th>{t('adminColName')}</th>
                      <th>{t('adminColEmail')}</th>
                      <th>{t('adminColRole')}</th>
                      <th>{t('adminColStatus')}</th>
                      <th>{t('adminColActions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const isSelf = Number(u.id) === Number(currentUser?.id);
                      return (
                        <tr key={u.id}>
                          <td>{u.id}</td>
                          <td>{u.full_name}</td>
                          <td>{u.email}</td>
                          <td>
                            <span
                              className={`badge ${u.role === 'admin' ? 'bg-primary' : 'bg-secondary'}`}
                            >
                              {u.role === 'admin' ? t('roleAdmin') : t('roleUser')}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`badge ${u.is_active ? 'bg-success' : 'bg-danger'}`}
                            >
                              {u.is_active ? t('statusActive') : t('statusInactive')}
                            </span>
                          </td>
                          <td>
                            <div className="d-flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary"
                                disabled={isSelf && u.role === 'admin'}
                                onClick={() => handleToggleRole(u)}
                              >
                                {u.role === 'admin' ? t('makeUser') : t('makeAdmin')}
                              </button>
                              <button
                                type="button"
                                className={`btn btn-sm ${
                                  u.is_active ? 'btn-outline-danger' : 'btn-outline-success'
                                }`}
                                disabled={isSelf && Boolean(u.is_active)}
                                onClick={() => handleToggleActive(u)}
                              >
                                {u.is_active ? t('deactivate') : t('activate')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'Services' && (
            <div className="admin-panel">
              <h3>{t('adminAddServiceTitle')}</h3>
              <form className="admin-service-form" onSubmit={handleServiceSubmit}>
                <div className="profile-form-group">
                  <label htmlFor="svc-key">{t('adminServiceKeyLabel')}</label>
                  <input
                    id="svc-key"
                    type="text"
                    value={serviceForm.service_key}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, service_key: e.target.value }))
                    }
                    placeholder="nid-5"
                    required
                  />
                </div>

                <div className="profile-form-group">
                  <label htmlFor="svc-cat">{t('adminCategoryLabel')}</label>
                  <select
                    id="svc-cat"
                    value={serviceForm.category_id}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, category_id: e.target.value }))
                    }
                  >
                    {Object.entries(servicesData).map(([catId, cat]) => (
                      <option key={catId} value={catId}>
                        {categoryTitle(catId, cat.title)} ({catId})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="profile-form-group">
                  <label htmlFor="svc-name">{t('adminServiceNameLabel')}</label>
                  <input
                    id="svc-name"
                    type="text"
                    value={serviceForm.service_name}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, service_name: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="profile-form-group">
                  <label htmlFor="svc-cost">{t('adminEstimatedCostLabel')}</label>
                  <input
                    id="svc-cost"
                    type="text"
                    value={serviceForm.estimated_cost}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, estimated_cost: e.target.value }))
                    }
                  />
                </div>

                <div className="profile-form-group">
                  <label htmlFor="svc-time">{t('adminProcessingTimeLabel')}</label>
                  <input
                    id="svc-time"
                    type="text"
                    value={serviceForm.processing_time}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, processing_time: e.target.value }))
                    }
                  />
                </div>

                <div className="profile-form-group">
                  <label htmlFor="svc-link">{t('adminOfficialLinkLabel')}</label>
                  <input
                    id="svc-link"
                    type="url"
                    value={serviceForm.official_link}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, official_link: e.target.value }))
                    }
                  />
                </div>

                <div className="profile-form-group admin-service-form-full">
                  <label htmlFor="svc-overview">{t('adminOverviewLabel')}</label>
                  <textarea
                    id="svc-overview"
                    rows={3}
                    value={serviceForm.overview}
                    onChange={(e) =>
                      setServiceForm((prev) => ({ ...prev, overview: e.target.value }))
                    }
                  />
                </div>

                <div className="profile-form-group admin-service-form-full">
                  <label htmlFor="svc-docs">{t('adminRequiredDocsLabel')}</label>
                  <textarea
                    id="svc-docs"
                    rows={3}
                    value={serviceForm.required_documents_text}
                    onChange={(e) =>
                      setServiceForm((prev) => ({
                        ...prev,
                        required_documents_text: e.target.value,
                      }))
                    }
                  />
                </div>

                <div className="admin-service-form-full">
                  <button
                    type="submit"
                    className="account-action-button"
                    disabled={savingService}
                  >
                    {savingService ? t('saving') : t('adminSaveServiceBtn')}
                  </button>
                </div>
              </form>

              <h3>{t('adminManagedOverrides')}</h3>
              {managedServices.length === 0 ? (
                <p className="text-muted mb-0">{t('adminNoManagedServices')}</p>
              ) : (
                <div className="admin-list">
                  {managedServices.map((svc) => (
                    <div className="admin-list-card" key={svc.service_key}>
                      <div className="admin-list-card-header">
                        <div>
                          <h4>
                            {serviceName(svc.service_name)} ({svc.service_key})
                          </h4>
                          <p className="text-muted small mb-1">
                            {categoryTitle(svc.category_id, svc.category_name)}
                          </p>
                          {svc.overview && <p className="mb-0 small">{svc.overview}</p>}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => handleDeleteManagedService(svc.service_key)}
                        >
                          {t('delete')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'Feedback' && (
            <div className="admin-panel">
              {feedbacks.length === 0 ? (
                <p className="text-muted mb-0">{t('adminNoFeedback')}</p>
              ) : (
                <div className="admin-list">
                  {feedbacks.map((fb) => (
                    <div className="admin-list-card" key={fb.id}>
                      <div className="admin-list-card-header">
                        <div>
                          <h4>
                            {fb.subject}{' '}
                            <span className="badge bg-secondary ms-2" style={{ fontSize: '11px' }}>
                              {feedbackStatusLabel(fb.status)}
                            </span>
                          </h4>
                          <p className="text-muted small mb-1">
                            {feedbackTypeLabel(fb.feedback_type)} • {t('adminFeedbackFrom')}:{' '}
                            {fb.user_name} ({fb.user_email})
                          </p>
                        </div>
                      </div>

                      <p className="mb-2">{fb.message}</p>

                      <textarea
                        className="form-control mb-2"
                        rows={2}
                        placeholder={t('adminResponsePlaceholder')}
                        value={responseDrafts[fb.id] ?? ''}
                        onChange={(e) =>
                          setResponseDrafts((prev) => ({
                            ...prev,
                            [fb.id]: e.target.value,
                          }))
                        }
                      />

                      <div className="admin-feedback-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary"
                          onClick={() => handleFeedbackUpdate(fb.id, 'reviewed')}
                        >
                          {t('markReviewed')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success"
                          onClick={() => handleFeedbackUpdate(fb.id, 'resolved')}
                        >
                          {t('markResolved')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'Documents' && (
            <div className="admin-panel">
              {documents.length === 0 ? (
                <p className="text-muted mb-0">{t('adminNoDocs')}</p>
              ) : (
                <div className="table-responsive">
                  <table className="table align-middle mb-0">
                    <thead>
                      <tr>
                        <th>{t('adminColId')}</th>
                        <th>{t('adminColDocName')}</th>
                        <th>{t('adminColType')}</th>
                        <th>{t('adminColOwner')}</th>
                        <th>{t('adminColAction')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {documents.map((doc) => (
                        <tr key={doc.id}>
                          <td>{doc.id}</td>
                          <td>{doc.document_name}</td>
                          <td>{doc.document_type || t('docsFallbackType')}</td>
                          <td>
                            {doc.user_name} ({doc.user_email})
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() => handleDeleteDocument(doc.id)}
                            >
                              {t('delete')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default AdminDashboard;
