// AgMail Product Introduction Page - JavaScript

document.addEventListener('DOMContentLoaded', function() {
    // Initialize features grid
    initializeFeatures();
    
    // Initialize workflows
    initializeWorkflows();
    
    // Initialize animations
    initializeAnimations();
});

// Feature data
const features = [
    {
        icon: '🎯',
        title: 'Smart Categorization',
        description: 'Automatically categorizes emails by intent using hybrid keyword + AI approach. 70% faster than pure AI solutions.'
    },
    {
        icon: '📊',
        title: 'Daily Briefs',
        description: 'Get "What matters today" summaries with action items, deadlines, and follow-ups in one concise report.'
    },
    {
        icon: '✍️',
        title: 'Reply Assistant',
        description: 'Draft professional replies in multiple tones. Maintains thread context and learns your communication style.'
    },
    {
        icon: '📅',
        title: 'Meeting Scheduling',
        description: 'Auto-detects meeting requests, checks calendar availability, suggests times, and generates ICS invites.'
    },
    {
        icon: '⚡',
        title: 'Browser Automation',
        description: 'Execute complex workflows on any web page. Natural language task setup with intelligent fallback system.'
    },
    {
        icon: '🔇',
        title: 'Noise Filtering',
        description: 'Filters spam, promos, and newsletters. Learns from your feedback to improve accuracy over time.'
    },
    {
        icon: '🧠',
        title: 'Thread Memory',
        description: 'Maintains context across long email chains. Tracks agreements, next steps, and conversation history.'
    },
    {
        icon: '💰',
        title: 'Cost Efficient',
        description: '70% fewer API calls through smart pre-filtering. Batch processing and local caching for optimal performance.'
    }
];

// Workflow data
const workflows = {
    current: [
        {
            title: 'Inbox Scanning & Categorization',
            description: 'Automatically scans inbox at scheduled intervals, categorizes emails using hybrid approach, and applies labels automatically.',
            schedule: 'Configurable: hourly, daily, or custom'
        },
        {
            title: 'Daily Brief Generation',
            description: 'Scheduled daily summaries that extract key information, highlight action items, and track deadlines.',
            schedule: 'Daily at configured time'
        },
        {
            title: 'Spam Filtering',
            description: 'Automatic spam detection with bulk filtering, learning from user feedback, and customizable rules.',
            schedule: 'Hourly or on-demand'
        },
        {
            title: 'Meeting Scheduling',
            description: 'Detects meeting requests, checks calendar availability, suggests time slots, and generates ICS invites.',
            schedule: 'Real-time detection'
        },
        {
            title: 'Browser Automation',
            description: 'Extract data, fill forms, click buttons, and execute multi-step web workflows using natural language.',
            schedule: 'On-demand via chat'
        }
    ],
    roadmap: [
        {
            title: 'Multi-Account Support',
            description: 'Switch between email accounts, cross-account search, and unified inbox view.',
            phase: 'Phase 2'
        },
        {
            title: 'Advanced Analytics',
            description: 'Email response time tracking, productivity metrics, volume trends, and category distribution.',
            phase: 'Phase 3'
        },
        {
            title: 'Team Collaboration',
            description: 'Shared workflows, team briefs, and collaborative categorization features.',
            phase: 'Phase 3'
        },
        {
            title: 'Mobile Companion App',
            description: 'iOS/Android apps with push notifications, mobile briefs, and quick actions.',
            phase: 'Phase 3'
        }
    ]
};

function initializeFeatures() {
    const featuresGrid = document.querySelector('.features-grid');
    if (!featuresGrid) return;
    
    features.forEach(feature => {
        const card = document.createElement('div');
        card.className = 'feature-card';
        card.innerHTML = `
            <div class="feature-icon">${feature.icon}</div>
            <h3>${feature.title}</h3>
            <p>${feature.description}</p>
        `;
        featuresGrid.appendChild(card);
    });
}

function initializeWorkflows() {
    const workflowsTabs = document.querySelector('.workflows-tabs');
    const workflowsPanels = document.querySelector('.workflows-panels');
    
    if (!workflowsTabs || !workflowsPanels) return;
    
    // Create tabs
    const currentTab = document.createElement('button');
    currentTab.className = 'workflow-tab active';
    currentTab.textContent = 'Current Workflows';
    currentTab.onclick = () => switchWorkflowTab('current', currentTab);
    
    const roadmapTab = document.createElement('button');
    roadmapTab.className = 'workflow-tab';
    roadmapTab.textContent = 'Roadmap';
    roadmapTab.onclick = () => switchWorkflowTab('roadmap', roadmapTab);
    
    workflowsTabs.appendChild(currentTab);
    workflowsTabs.appendChild(roadmapTab);
    
    // Create panels
    const currentPanel = createWorkflowPanel('current', workflows.current);
    const roadmapPanel = createWorkflowPanel('roadmap', workflows.roadmap);
    
    workflowsPanels.appendChild(currentPanel);
    workflowsPanels.appendChild(roadmapPanel);
}

function createWorkflowPanel(id, workflowList) {
    const panel = document.createElement('div');
    panel.className = `workflow-panel ${id === 'current' ? 'active' : ''}`;
    panel.id = `panel-${id}`;
    
    workflowList.forEach(workflow => {
        const item = document.createElement('div');
        item.className = 'workflow-item';
        item.style.cssText = 'margin-bottom: 1.5rem; padding: 1.5rem; background: var(--bg-light); border-radius: 8px;';
        item.innerHTML = `
            <h4 style="margin-bottom: 0.5rem; color: var(--text-dark);">${workflow.title}</h4>
            <p style="color: var(--text-light); margin-bottom: 0.5rem;">${workflow.description}</p>
            ${workflow.schedule ? `<span style="font-size: 0.875rem; color: var(--primary-color);">${workflow.schedule}</span>` : ''}
            ${workflow.phase ? `<span style="font-size: 0.875rem; color: var(--secondary-color);">${workflow.phase}</span>` : ''}
        `;
        panel.appendChild(item);
    });
    
    return panel;
}

function switchWorkflowTab(tab, button) {
    // Update tab styles
    document.querySelectorAll('.workflow-tab').forEach(t => t.classList.remove('active'));
    button.classList.add('active');
    
    // Update panel visibility
    document.querySelectorAll('.workflow-panel').forEach(p => p.classList.remove('active'));
    document.getElementById(`panel-${tab}`).classList.add('active');
}

function initializeAnimations() {
    // Intersection Observer for fade-in animations
    const observerOptions = {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
    };
    
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.style.opacity = '1';
                entry.target.style.transform = 'translateY(0)';
            }
        });
    }, observerOptions);
    
    // Observe feature cards
    document.querySelectorAll('.feature-card').forEach(card => {
        card.style.opacity = '0';
        card.style.transform = 'translateY(20px)';
        card.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
        observer.observe(card);
    });
    
    // Observe step cards
    document.querySelectorAll('.step-card').forEach(card => {
        card.style.opacity = '0';
        card.style.transform = 'translateY(20px)';
        card.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
        observer.observe(card);
    });
}
