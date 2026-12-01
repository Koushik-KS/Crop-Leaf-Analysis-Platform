import { FiCheckCircle } from 'react-icons/fi';
import { SUPPORTED_CROPS } from '../../utils/constants';
import { useLanguage } from '../../context/LanguageContext';

const SupportedCropsBar = ({ label }) => {
  const { t, tCrop } = useLanguage();
  const resolvedLabel = label || t('common.supportedCrops');

  return (
    <div className="kv-crops-bar">
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kv-text-secondary)' }}>
        {resolvedLabel}:
      </span>
      {SUPPORTED_CROPS.map((crop) => (
        <span key={crop} className="kv-crop-chip">
          <FiCheckCircle size={12} />
          <span>{tCrop(crop)}</span>
        </span>
      ))}
    </div>
  );
};

export default SupportedCropsBar;
