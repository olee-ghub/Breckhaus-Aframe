export function feedbackStatus() {
  return {
    built: false,
    status: "stub",
    message: "The results log is stubbed in version one. Nothing done, and nothing booked, is written back into market setup.",
  };
}

export function recordFeedback() {
  const error = new Error("feedback_stub");
  error.code = "feedback_stub";
  throw error;
}
