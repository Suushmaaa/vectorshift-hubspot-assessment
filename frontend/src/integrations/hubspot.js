// frontend/src/integrations/hubspot.js - FIXED VERSION
import { useState } from 'react';
import { Box, Button, Typography, CircularProgress, Alert } from '@mui/material';
import axios from 'axios';

// HubSpot utility functions
export const connectHubSpot = async (user, org) => {
    try {
        console.log(`🚀 Connecting HubSpot for user: ${user}, org: ${org}`);
        
        const formData = new FormData();
        formData.append('user_id', user);
        formData.append('org_id', org);
        
        const response = await axios.post(`http://localhost:8000/integrations/hubspot/authorize`, formData);
        const authData = response?.data;
        const authURL = authData?.auth_url || authData; // Handle both formats
        
        if (!authURL) {
            throw new Error('No authorization URL received');
        }

        console.log('🔗 Opening authorization window:', authURL);
        const newWindow = window.open(authURL, 'HubSpot Authorization', 'width=600,height=700,scrollbars=yes,resizable=yes');

        if (!newWindow) {
            throw new Error('Popup was blocked. Please allow popups and try again.');
        }

        // Return a promise that resolves when the window closes
        return new Promise((resolve, reject) => {
            const pollTimer = window.setInterval(() => {
                try {
                    if (newWindow.closed) {
                        window.clearInterval(pollTimer);
                        console.log('✅ Authorization window closed');
                        resolve({ success: true });
                    }
                } catch (e) {
                    // Cross-origin errors are expected and can be ignored
                    if (newWindow.closed) {
                        window.clearInterval(pollTimer);
                        console.log('✅ Authorization window closed');
                        resolve({ success: true });
                    }
                }
            }, 500); // Check every 500ms

            // Timeout after 5 minutes
            setTimeout(() => {
                window.clearInterval(pollTimer);
                if (!newWindow.closed) {
                    newWindow.close();
                }
                reject(new Error('Authorization timeout'));
            }, 300000);
        });

    } catch (e) {
        console.error('❌ HubSpot connection error:', e);
        return { success: false, error: e?.response?.data?.detail || e.message };
    }
};

export const getHubSpotCredentials = async (user, org, maxRetries = 5, delay = 2000) => {
    for (let i = 0; i < maxRetries; i++) {
        try {
            console.log(`🔍 Getting HubSpot credentials (attempt ${i + 1}/${maxRetries})`);
            
            const formData = new FormData();
            formData.append('user_id', user);
            formData.append('org_id', org);
            
            const response = await axios.post(`http://localhost:8000/integrations/hubspot/credentials`, formData);
            const credentials = response.data; 
            
            if (credentials && credentials.access_token) {
                console.log('✅ HubSpot credentials retrieved successfully');
                return { success: true, credentials };
            }
            
            throw new Error('No valid credentials received');
            
        } catch (e) {
            const error = e?.response?.data?.detail || e.message;
            console.warn(`⚠️ Attempt ${i + 1} failed:`, error);
            
            if (i === maxRetries - 1) {
                return { success: false, error: `Failed to get credentials after ${maxRetries} attempts: ${error}` };
            }
            
            // Wait before retrying
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
};

export const fetchHubSpotItems = async (credentials) => {
    try {
        console.log('📡 Fetching HubSpot items...');
        
        const formData = new FormData();
        formData.append('credentials', JSON.stringify(credentials));
        
        const response = await axios.post(`http://localhost:8000/integrations/hubspot/load`, formData);
        const items = response.data;
        
        console.log(`✅ Retrieved ${items.length} HubSpot items`);
        return { success: true, items };
        
    } catch (e) {
        const error = e?.response?.data?.detail || e.message;
        console.error('❌ Error fetching HubSpot items:', error);
        return { success: false, error };
    }
};

export const HubSpotIntegration = ({ user, org, integrationParams, setIntegrationParams }) => {
    const [status, setStatus] = useState('ready'); 
    const [message, setMessage] = useState('');
    const [items, setItems] = useState([]);

    const handleConnect = async () => {
        try {
            setStatus('connecting');
            setMessage('Opening HubSpot authorization...');
            
            // Step 1: Start OAuth flow and wait for completion
            const authResult = await connectHubSpot(user, org);
            if (!authResult.success) {
                throw new Error(authResult.error);
            }

            setStatus('authorizing');
            setMessage('Authorization completed, getting credentials...');
            
            // Step 2: Get credentials with retries
            const credResult = await getHubSpotCredentials(user, org);
            
            if (!credResult.success) {
                throw new Error(credResult.error);
            }

            setStatus('fetching');
            setMessage('Fetching HubSpot items...');
            
            // Step 3: Fetch items
            const itemsResult = await fetchHubSpotItems(credResult.credentials);
            
            if (itemsResult.success) {
                setItems(itemsResult.items);
                setStatus('success');
                setMessage(`Successfully retrieved ${itemsResult.items.length} items from HubSpot`);
                
                // Set integration params
                setIntegrationParams({
                    type: 'HubSpot',
                    credentials: credResult.credentials
                });
                
                // Log results
                console.log('=== HUBSPOT INTEGRATION SUCCESS ===');
                console.log(`Total items: ${itemsResult.items.length}`);
                
                // Group by type and log
                const itemsByType = itemsResult.items.reduce((acc, item) => {
                    const type = item.type || 'Unknown';
                    acc[type] = (acc[type] || []).concat(item);
                    return acc;
                }, {});
                
                Object.keys(itemsByType).forEach(type => {
                    console.log(`\n${type}s (${itemsByType[type].length}):`);
                    console.table(itemsByType[type].slice(0, 10));
                });
                
            } else {
                throw new Error(itemsResult.error);
            }
            
        } catch (error) {
            setStatus('error');
            setMessage(`Error: ${error.message}`);
            console.error('❌ HubSpot integration error:', error);
        }
    };

    const handleReset = () => {
        setStatus('ready');
        setMessage('');
        setItems([]);
        setIntegrationParams({});
    };

    const getStatusColor = () => {
        switch (status) {
            case 'success': return 'success';
            case 'error': return 'error';
            case 'connecting':
            case 'authorizing':
            case 'fetching': return 'info';
            default: return 'info';
        }
    };

    const getButtonText = () => {
        switch (status) {
            case 'connecting': return 'Opening Authorization...';
            case 'authorizing': return 'Getting Credentials...';
            case 'fetching': return 'Fetching Items...';
            case 'success': return 'Connected Successfully';
            case 'error': return 'Retry Connection';
            default: return 'Connect to HubSpot';
        }
    };

    const isLoading = ['connecting', 'authorizing', 'fetching'].includes(status);
    const isConnected = status === 'success';

    return (
        <Box sx={{ mt: 3, p: 3, border: '1px solid #ddd', borderRadius: 2, maxWidth: 500 }}>
            <Typography variant="h6" gutterBottom>
                🚀 HubSpot Integration
            </Typography>
            
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Connect to HubSpot to import contacts, companies, and deals
            </Typography>

            {message && (
                <Alert severity={getStatusColor()} sx={{ mb: 2 }}>
                    {message}
                </Alert>
            )}

            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                <Button
                    variant={isConnected ? "outlined" : "contained"}
                    onClick={isConnected ? handleReset : handleConnect}
                    disabled={isLoading}
                    startIcon={isLoading ? <CircularProgress size={16} /> : null}
                    color={isConnected ? "secondary" : "primary"}
                >
                    {isConnected ? 'Reset' : getButtonText()}
                </Button>
                
                {isConnected && (
                    <Typography variant="body2" color="success.main">
                        ✅ {items.length} items ready
                    </Typography>
                )}
            </Box>

            {isConnected && items.length > 0 && (
                <Box sx={{ mt: 2 }}>
                    <Typography variant="subtitle2" gutterBottom>
                        Items Summary:
                    </Typography>
                    {Object.entries(
                        items.reduce((acc, item) => {
                            const type = item.type || 'Unknown';
                            acc[type] = (acc[type] || 0) + 1;
                            return acc;
                        }, {})
                    ).map(([type, count]) => (
                        <Typography key={type} variant="body2" sx={{ ml: 1 }}>
                            • {type}: {count}
                        </Typography>
                    ))}
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        Check browser console for detailed item list
                    </Typography>
                </Box>
            )}

            {status === 'connecting' && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 2, fontStyle: 'italic' }}>
                    💡 If the popup was blocked, please allow popups and try again
                </Typography>
            )}
        </Box>
    );
};