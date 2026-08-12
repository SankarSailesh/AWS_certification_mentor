"use client";

import { useState } from "react";
import Link from "next/link";
import { ChatWidget } from "../chat-widget";

export default function LandingPage() {
  const [showChat, setShowChat] = useState(false);

  return (
    <div className="landing-page">
      {/* Navigation */}
      <nav className="landing-nav">
        <div className="nav-container">
          <div className="nav-brand">
            <span className="brand-icon">☁️</span>
            <span className="brand-name">AWS Certificates Pro</span>
          </div>
          <div className="nav-links">
            <a href="#features">Features</a>
            <a href="#services">Services</a>
            <a href="#why-us">Why Us</a>
            <a href="#cta">Get Started</a>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-container">
          <div className="hero-content">
            <h1 className="hero-title">
              Master AWS Certification
              <span className="gradient-text"> with Confidence</span>
            </h1>
            <p className="hero-subtitle">
              Comprehensive exam preparation platform designed to help you pass AWS certification exams on your first attempt. Learn from industry experts and practice with real-world scenarios.
            </p>
            <div className="hero-buttons">
              <button className="btn btn-primary">Start Free Trial</button>
              <button className="btn btn-secondary">Watch Demo</button>
            </div>
            <div className="hero-stats">
              <div className="stat">
                <span className="stat-number">50K+</span>
                <span className="stat-label">Certified Professionals</span>
              </div>
              <div className="stat">
                <span className="stat-number">98%</span>
                <span className="stat-label">Success Rate</span>
              </div>
              <div className="stat">
                <span className="stat-number">15+</span>
                <span className="stat-label">AWS Certifications</span>
              </div>
            </div>
          </div>
          <div className="hero-image">
            <div className="certificate-card">
              <div className="certificate-badge">AWS Certified</div>
              <div className="certificate-content">
                <p>Solutions Architect</p>
                <p className="cert-level">Professional</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="features-section">
        <div className="section-container">
          <h2 className="section-title">Powerful Learning Features</h2>
          <p className="section-subtitle">Everything you need to succeed in AWS certifications</p>
          
          <div className="features-grid">
            <div className="feature-card">
              <div className="feature-icon">🎓</div>
              <h3>Expert-Crafted Courses</h3>
              <p>Learn from AWS Solutions Architects with years of industry experience</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">🧪</div>
              <h3>Realistic Practice Exams</h3>
              <p>1000+ questions with detailed explanations matching actual exam patterns</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">⏱️</div>
              <h3>Flexible Learning</h3>
              <p>Study at your own pace with lifetime access to all course materials</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">📊</div>
              <h3>Progress Tracking</h3>
              <p>Detailed analytics to identify weak areas and optimize study time</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">🤖</div>
              <h3>AI-Powered Assistance</h3>
              <p>Get instant answers to your questions with our intelligent tutor</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">🏆</div>
              <h3>Certification Guarantee</h3>
              <p>Pass your exam or get your money back - we're that confident</p>
            </div>
          </div>
        </div>
      </section>

      {/* Services Section */}
      <section id="services" className="services-section">
        <div className="section-container">
          <h2 className="section-title">Our Certification Programs</h2>
          
          <div className="services-grid">
            <div className="service-card">
              <div className="service-level">Associate Level</div>
              <h3>Cloud Practitioner</h3>
              <ul className="service-list">
                <li>✓ Fundamentals of AWS</li>
                <li>✓ Service overview & pricing</li>
                <li>✓ Cloud concepts</li>
                <li>✓ 50+ video lectures</li>
                <li>✓ 500+ practice questions</li>
              </ul>
              <div className="service-price">$49</div>
              <button className="btn btn-outline">Enroll Now</button>
            </div>

            <div className="service-card featured">
              <div className="featured-badge">Most Popular</div>
              <div className="service-level">Associate Level</div>
              <h3>Solutions Architect</h3>
              <ul className="service-list">
                <li>✓ Design scalable systems</li>
                <li>✓ EC2, RDS, S3 mastery</li>
                <li>✓ Security & compliance</li>
                <li>✓ 100+ video lectures</li>
                <li>✓ 800+ practice questions</li>
              </ul>
              <div className="service-price">$79</div>
              <button className="btn btn-primary">Enroll Now</button>
            </div>

            <div className="service-card">
              <div className="service-level">Professional Level</div>
              <h3>Solutions Architect Pro</h3>
              <ul className="service-list">
                <li>✓ Advanced architecture</li>
                <li>✓ Complex scenarios</li>
                <li>✓ Migration strategies</li>
                <li>✓ 150+ video lectures</li>
                <li>✓ 1000+ practice questions</li>
              </ul>
              <div className="service-price">$129</div>
              <button className="btn btn-outline">Enroll Now</button>
            </div>
          </div>
        </div>
      </section>

      {/* Why Us Section */}
      <section id="why-us" className="why-us-section">
        <div className="section-container">
          <h2 className="section-title">Why Choose AWS Certificates Pro?</h2>
          
          <div className="why-grid">
            <div className="why-item">
              <div className="why-number">1</div>
              <h4>Industry-Leading Pass Rate</h4>
              <p>Our students achieve a 98% pass rate - significantly higher than the industry average of 65%</p>
            </div>
            <div className="why-item">
              <div className="why-number">2</div>
              <h4>Real-World Experience</h4>
              <p>Learn from instructors with 10+ years of AWS hands-on experience in production environments</p>
            </div>
            <div className="why-item">
              <div className="why-number">3</div>
              <h4>Updated Content</h4>
              <p>Curriculum updated within 30 days of AWS service changes - always current and relevant</p>
            </div>
            <div className="why-item">
              <div className="why-number">4</div>
              <h4>24/7 Community Support</h4>
              <p>Connect with thousands of learners and get answers from certified AWS professionals</p>
            </div>
            <div className="why-item">
              <div className="why-number">5</div>
              <h4>Money-Back Guarantee</h4>
              <p>30-day satisfaction guarantee. Pass your exam or we'll refund your entire investment</p>
            </div>
            <div className="why-item">
              <div className="why-number">6</div>
              <h4>Career Growth</h4>
              <p>Get access to exclusive job board with AWS positions from top companies</p>
            </div>
          </div>
        </div>
      </section>

      {/* Testimonials Section */}
      <section className="testimonials-section">
        <div className="section-container">
          <h2 className="section-title">Success Stories</h2>
          
          <div className="testimonials-grid">
            <div className="testimonial">
              <div className="stars">⭐⭐⭐⭐⭐</div>
              <p className="testimonial-text">
                "The practice exams were incredibly helpful. They prepared me for every question type I encountered on the real exam. Passed on my first try!"
              </p>
              <div className="testimonial-author">
                <div className="author-name">Sarah Chen</div>
                <div className="author-title">Solutions Architect at TechCorp</div>
              </div>
            </div>

            <div className="testimonial">
              <div className="stars">⭐⭐⭐⭐⭐</div>
              <p className="testimonial-text">
                "The course structure is perfect for beginners. Each section builds on the previous one. Worth every penny!"
              </p>
              <div className="testimonial-author">
                <div className="author-name">Michael Rodriguez</div>
                <div className="author-title">Cloud Engineer at StartupXYZ</div>
              </div>
            </div>

            <div className="testimonial">
              <div className="stars">⭐⭐⭐⭐⭐</div>
              <p className="testimonial-text">
                "The AI tutor answered all my confusing questions instantly. Having a mentor available 24/7 was game-changing for my study routine."
              </p>
              <div className="testimonial-author">
                <div className="author-name">Emily Watson</div>
                <div className="author-title">DevOps Lead at CloudFirst</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section id="cta" className="cta-section">
        <div className="section-container cta-container">
          <h2>Ready to Earn Your AWS Certification?</h2>
          <p>Join 50,000+ professionals who've advanced their careers with our platform</p>
          <div className="cta-buttons">
            <button className="btn btn-primary btn-large">Start Learning Today</button>
            <button className="btn btn-secondary btn-large" onClick={() => setShowChat(true)}>
              Chat with AI Agent
            </button>
          </div>
          <p className="cta-guarantee">✓ 30-day money-back guarantee • No credit card required</p>
        </div>
      </section>

      {/* Chat Widget */}
      {showChat && (
        <ChatWidget onClose={() => setShowChat(false)} />
      )}

      {/* Floating Chat Button */}
      <button 
        className="floating-chat-btn"
        onClick={() => setShowChat(true)}
        title="Chat with AI Agent"
      >
        <span className="chat-icon-content">
          <span className="chat-emoji">💬</span>
          <span className="chat-label">Zaby</span>
        </span>
      </button>

      {/* Footer */}
      <footer className="landing-footer">
        <div className="footer-container">
          <div className="footer-section">
            <h4>AWS Certificates Pro</h4>
            <p>The leading platform for AWS certification preparation and career advancement.</p>
          </div>
          <div className="footer-section">
            <h5>Certifications</h5>
            <ul>
              <li><a href="#">Cloud Practitioner</a></li>
              <li><a href="#">Solutions Architect</a></li>
              <li><a href="#">Developer Associate</a></li>
              <li><a href="#">SysOps Administrator</a></li>
            </ul>
          </div>
          <div className="footer-section">
            <h5>Company</h5>
            <ul>
              <li><a href="#">About Us</a></li>
              <li><a href="#">Blog</a></li>
              <li><a href="#">Contact</a></li>
              <li><a href="#">Careers</a></li>
            </ul>
          </div>
          <div className="footer-section">
            <h5>Legal</h5>
            <ul>
              <li><a href="#">Privacy Policy</a></li>
              <li><a href="#">Terms of Service</a></li>
              <li><a href="#">Refund Policy</a></li>
              <li><a href="#">Contact Support</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <p>&copy; 2026 AWS Certificates Pro. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
