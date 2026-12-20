export function dispatchApplicationBack({
  closeOverlay = () => false,
  closeProfile = () => false,
  handleStudyBack = () => false
} = {}) {
  if (closeOverlay()) return "overlay";
  if (closeProfile()) return "profile";
  if (handleStudyBack()) return "study";
  return "exit";
}
