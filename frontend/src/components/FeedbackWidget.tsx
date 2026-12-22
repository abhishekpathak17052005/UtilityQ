import { useState } from "react";
import { useLocation } from "wouter";
import { Loader2, MessageSquarePlus, Star, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { trackFeedbackSubmitted } from "@/lib/analytics";
import { trpc } from "@/lib/trpc";

export function FeedbackWidget() {
  const { user } = useAuth();
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<
    "bug" | "feature" | "billing" | "general"
  >("general");
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState("");

  const submitMutation = trpc.telemetry.submitFeedback.useMutation({
    onSuccess: () => {
      trackFeedbackSubmitted({
        feedback_category: category,
        rating,
        page_path: location || "/",
      });
      toast.success("Thank you! Your feedback was sent to the UtilityQ team.");
      setMessage("");
      setRating(5);
      setCategory("general");
      setOpen(false);
    },
    onError: err => {
      toast.error(err.message || "Could not submit feedback.");
    },
  });

  // Do not float the customer feedback pill over the Superadmin monitoring console itself
  if (location.startsWith("/superadmin")) return null;

  const handleOpen = () => {
    if (!name && user?.name) setName(user.name);
    if (!email && user?.email) setEmail(user.email);
    setOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMutation.mutate({
      name: (name || user?.name || "").trim(),
      email: (email || user?.email || "").trim(),
      category,
      rating,
      message: message.trim(),
      pagePath: location || "/",
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="uq-feedback-trigger"
        aria-label="Send customer feedback"
        style={{
          position: "fixed",
          right: "20px",
          bottom: "20px",
          zIndex: 45,
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          padding: "9px 14px",
          borderRadius: "999px",
          border: "1px solid #A7F3D0",
          background: "#FFFFFF",
          color: "#064E3B",
          fontSize: "12.5px",
          fontWeight: 700,
          boxShadow: "0 10px 24px rgba(15, 23, 42, 0.12)",
          cursor: "pointer",
        }}
      >
        <MessageSquarePlus size={15} color="#047857" />
        <span>Feedback</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            background: "rgba(15, 23, 42, 0.45)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "430px",
              maxHeight: "calc(100dvh - 32px)",
              overflowY: "auto",
              background: "#FFFFFF",
              borderRadius: "16px",
              padding: "22px",
              boxShadow: "0 24px 60px rgba(15, 23, 42, 0.25)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "14px",
              }}
            >
              <div>
                <h3
                  id="feedback-modal-title"
                  style={{
                    margin: 0,
                    fontSize: "17px",
                    fontWeight: 800,
                    color: "#0F172A",
                  }}
                >
                  Share Feedback
                </h3>
                <p
                  style={{
                    margin: "2px 0 0",
                    fontSize: "12px",
                    color: "#64748B",
                  }}
                >
                  Help us improve UtilityQ
                </p>
              </div>
              <button
                type="button"
                aria-label="Close feedback modal"
                onClick={() => setOpen(false)}
                style={{
                  border: "none",
                  background: "#F1F5F9",
                  borderRadius: "8px",
                  width: "30px",
                  height: "30px",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                }}
              >
                <label style={{ fontSize: "12px", fontWeight: 600 }}>
                  Name
                  <input
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Your name"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  />
                </label>
                <label style={{ fontSize: "12px", fontWeight: 600 }}>
                  Email
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  />
                </label>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <label style={{ fontSize: "12px", fontWeight: 600 }}>
                  Category
                  <select
                    value={category}
                    onChange={e =>
                      setCategory(
                        e.target.value as
                          | "bug"
                          | "feature"
                          | "billing"
                          | "general"
                      )
                    }
                    style={{
                      display: "block",
                      marginTop: "4px",
                      padding: "7px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  >
                    <option value="general">General</option>
                    <option value="feature">Feature Request</option>
                    <option value="bug">Bug Report</option>
                    <option value="billing">Billing &amp; Plans</option>
                  </select>
                </label>

                <div style={{ fontSize: "12px", fontWeight: 600 }}>
                  Rating
                  <div
                    style={{ display: "flex", gap: "4px", marginTop: "6px" }}
                  >
                    {[1, 2, 3, 4, 5].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setRating(val)}
                        aria-label={`Rate ${val} out of 5`}
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: "2px",
                          cursor: "pointer",
                        }}
                      >
                        <Star
                          size={18}
                          fill={val <= rating ? "#059669" : "none"}
                          color={val <= rating ? "#059669" : "#CBD5E1"}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label style={{ fontSize: "12px", fontWeight: 600 }}>
                Message
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  placeholder="Tell us what works well or what we should improve..."
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #CBD5E1",
                  }}
                />
              </label>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "8px",
                  marginTop: "4px",
                }}
              >
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="button button-quiet"
                  style={{ padding: "8px 14px" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitMutation.isPending}
                  className="button button-primary"
                  style={{
                    padding: "8px 16px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  {submitMutation.isPending && (
                    <Loader2 size={14} className="animate-spin" />
                  )}
                  Submit Feedback
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
