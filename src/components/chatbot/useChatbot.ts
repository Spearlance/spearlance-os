import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { ChatMessage, Conversation } from './types';
import { useClient } from '@/contexts/ClientContext';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export interface UserProfile {
  name: string | null;
  avatar_url: string | null;
}

export const useChatbot = () => {
  const { selectedClient: selected, selectionConfirmed, userId } = useClient();
  const selectedClient = selectionConfirmed ? selected : null;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isOfferMode, setIsOfferMode] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const disposed = useRef(false);
  const justCreated = useRef<string | null>(null);

  useLayoutEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Fetch user profile once when chat opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const fetchProfile = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user && !cancelled) {
        const { data } = await supabase
          .from('profiles')
          .select('name, avatar_url')
          .eq('id', user.id)
          .maybeSingle();
        if (data && !cancelled) setUserProfile(data);
      }
    };
    fetchProfile();
    return () => { cancelled = true; };
  }, [isOpen]);

  // Load conversations when chat opens or client changes
  useEffect(() => {
    if (isOpen && selectedClient?.id) {
      loadConversations();
    }
  }, [isOpen, selectedClient?.id]);

  // Load active conversation messages when conversation changes
  useEffect(() => {
    if (activeConversationId) {
      // Do not replace a just-sent message with a racing read of an empty thread.
      if (activeConversationId !== justCreated.current) loadConversationMessages(activeConversationId);
      justCreated.current = null;
    } else {
      setMessages([]);
    }
  }, [activeConversationId]);

  const loadConversations = async () => {
    if (!selectedClient?.id) return;
    
    setIsLoadingConversations(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (disposed.current || !user || user.id !== userId) return null;

      // Step 1: Fetch conversations with creator names
      const { data, error } = await supabase
        .from('chat_conversations')
        .select(`
          *,
          creator:profiles!chat_conversations_user_id_fkey (name)
        `)
        .eq('client_id', selectedClient.id)
        .is('archived_at', null)
        .order('updated_at', { ascending: false });

      if (error) throw error;

      // Step 2: Get unique user IDs to fetch roles
      const userIds = [...new Set((data || []).map(conv => conv.user_id))];

      // Step 3: Fetch roles for these users
      const { data: rolesData } = await supabase
        .from('user_roles')
        .select('user_id, role')
        .in('user_id', userIds);

      // Step 4: Create a map of user_id to role for quick lookup
      const roleMap = new Map(rolesData?.map(r => [r.user_id, r.role]));

      // Step 5: Transform data to include creator info
      const conversationsWithCreator = (data || []).map((conv: any) => ({
        ...conv,
        creator_name: conv.creator?.name || 'Unknown',
        creator_role: roleMap.get(conv.user_id) || 'client'
      }));
      
      if (disposed.current) return;
      setConversations(conversationsWithCreator);
      
      // Authorized staff can inspect shared threads. Only resume the caller's own work.
      const mine = conversationsWithCreator.find(c => c.user_id === userId);
      setActiveConversationId(current =>
        conversationsWithCreator.some(c => c.id === current) ? current : mine?.id ?? null
      );
    } catch (err: any) {
      toast.error("Error", { description: "Failed to load conversations." });
    } finally {
      setIsLoadingConversations(false);
    }
  };

  const loadConversationMessages = async (conversationId: string) => {
    if (!selectedClient) return;
    setMessages([]);
    setError(null);
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('role, content, created_at, chat_conversations!inner(id)')
        .eq('conversation_id', conversationId)
        .eq('chat_conversations.client_id', selectedClient.id)
        .is('chat_conversations.archived_at', null)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const loadedMessages: ChatMessage[] = data.map(msg => ({
        role: msg.role as 'user' | 'assistant' | 'system',
        content: msg.content,
        timestamp: new Date(msg.created_at)
      }));

      setMessages(loadedMessages);
    } catch (err: any) {
      toast.error("Error", { description: "Failed to load conversation." });
    } finally {
      setIsLoading(false);
    }
  };

  const createNewConversation = async (): Promise<string | null> => {
    if (!selectedClient?.id) return null;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (disposed.current || !user || user.id !== userId) return null;

      const { data, error } = await supabase
        .from('chat_conversations')
        .insert({
          client_id: selectedClient.id,
          user_id: user.id,
          title: 'New Conversation'
        })
        .select()
        .single();

      if (error) throw error;

      if (disposed.current) return null;
      justCreated.current = data.id;
      setActiveConversationId(data.id);
      setConversations(prev => [data, ...prev]);
      setMessages([]);

      return data.id;
    } catch (err: any) {
      toast.error("Error", { description: "Failed to create conversation." });
      return null;
    }
  };

  const saveMessage = async (message: ChatMessage, conversationId?: string) => {
    const convId = conversationId || activeConversationId;
    if (!convId || !selectedClient || disposed.current) return false;

    try {
      const { error } = await supabase
        .from('chat_messages')
        .insert({
          conversation_id: convId,
          role: message.role,
          content: message.content
        });

      if (error) throw error;

      // Update conversation updated_at
      await supabase
        .from('chat_conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', convId).eq('client_id', selectedClient.id).eq('user_id', userId);

      // Auto-generate title from first user message
      const conversation = conversations.find(c => c.id === convId);
      if (conversation && conversation.title === 'New Conversation' && message.role === 'user') {
        const autoTitle = generateTitle(message.content);
        await supabase
          .from('chat_conversations')
          .update({ title: autoTitle })
          .eq('id', convId).eq('client_id', selectedClient.id).eq('user_id', userId);
        
        setConversations(prev => 
          prev.map(c => c.id === convId ? { ...c, title: autoTitle } : c)
        );
      }
      return true;
    } catch {
      if (!disposed.current) setError('Message was not saved. Reload the conversation before continuing.');
      return false;
    }
  };

  const generateTitle = (firstMessage: string): string => {
    const cleaned = firstMessage.trim().slice(0, 50);
    return cleaned.length < firstMessage.trim().length ? cleaned + '...' : cleaned;
  };

  const archiveConversation = async (conversationId: string) => {
    if (!selectedClient || !userId || isLoading || disposed.current) return;
    try {
      const { error } = await supabase
        .from('chat_conversations')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', conversationId).eq('client_id', selectedClient.id).eq('user_id', userId);

      if (error) throw error;

      setConversations(prev => prev.filter(c => c.id !== conversationId));
      
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
        setMessages([]);
      }

      toast.info("Conversation Archived", { description: "This conversation will be auto-deleted in 30 days." });
    } catch (err: any) {
      toast.error("Error", { description: "Failed to archive conversation." });
    }
  };

  const sendMessage = async (content: string) => {
    if (!selectedClient || !userId || !content.trim() || isLoading || isLoadingConversations ||
        disposed.current || abortControllerRef.current) return;
    if (activeConversationId && !conversations.some(c =>
      c.id === activeConversationId && c.client_id === selectedClient.id && c.user_id === userId
    )) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsLoading(true);
    setError(null);

    // Create new conversation if none exists
    let conversationId = activeConversationId;
    
    if (!conversationId) {
      conversationId = await createNewConversation();
      
      if (!conversationId || controller.signal.aborted) {
        abortControllerRef.current = null;
        setIsLoading(false);
        return;
      }
    }

    const userMessage: ChatMessage = {
      role: 'user',
      content: content.trim(),
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    if (!await saveMessage(userMessage, conversationId) || controller.signal.aborted) {
      setIsLoading(false);
      abortControllerRef.current = null;
      return;
    }

    // Set up timeout for AI response
    const timeoutId = setTimeout(() => {
      if (disposed.current) return;
      controller.abort();
      setError("Request timed out. The AI is taking longer than expected.");
      setIsLoading(false);
      toast.error("Timeout", { description: "AI response took too long. Please try again." });
    }, 30000); // 30 seconds

    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      if (controller.signal.aborted) return;
      if (!session || session.user.id !== userId) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat-assistant`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({
            messages: [...messages, userMessage].map(m => ({ 
              role: m.role, 
              content: m.content 
            })),
            client_id: selectedClient.id,
            conversation_id: conversationId,
            offer_mode: isOfferMode
          }),
          signal: controller.signal
        }
      );

      if (controller.signal.aborted) return;
      if (response.status === 429) {
        setError("Rate limit exceeded. Please try again in a few minutes.");
        toast.error("Rate Limit Exceeded", { description: "You've reached the maximum number of requests. Please wait a bit." });
        return;
      }

      if (response.status === 403) {
        setError("Access denied to this conversation.");
        toast.error("Access Denied", { description: "Reopen a conversation you own for this client." });
        return;
      }

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('No response body');
      }

      const decoder = new TextDecoder();
      let assistantContent = '';

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        content: '',
        timestamp: new Date()
      };

      setMessages(prev => [...prev, assistantMessage]);

      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) return;
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim() || line.startsWith(':')) continue;
          if (!line.startsWith('data: ')) continue;

          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content;
            
            if (content) {
              assistantContent += content;
              setMessages(prev => {
                const updated = [...prev];
                const lastMessage = updated[updated.length - 1];
                if (lastMessage.role === 'assistant') {
                  lastMessage.content = assistantContent;
                }
                return updated;
              });
            }
          } catch (e) {
            // Expected for incomplete streaming chunks — no action needed
          }
        }
      }

      // Save complete assistant message
      assistantMessage.content = assistantContent;
      await saveMessage(assistantMessage, conversationId);

    } catch (err: any) {
      if (disposed.current) return;
      
      if (err.name === 'AbortError') {
        // Mark the user message as failed
        setMessages(prev => {
          const updated = [...prev];
          const userMsgIndex = updated.findIndex(m => 
            m.role === 'user' && 
            m.content === content.trim() && 
            !m.failed
          );
          if (userMsgIndex !== -1) {
            updated[userMsgIndex] = {
              ...updated[userMsgIndex],
              failed: true,
              errorMessage: 'Request timed out. Please try again.'
            };
          }
          return updated;
        });
        setError('Request was cancelled or timed out.');
        return;
      }

      console.error('Chat error:', err);
      
      // Mark the user message as failed with specific error
      setMessages(prev => {
        const updated = [...prev];
        const userMsgIndex = updated.findIndex(m => 
          m.role === 'user' && 
          m.content === content.trim() && 
          !m.failed
        );
        if (userMsgIndex !== -1) {
          updated[userMsgIndex] = {
            ...updated[userMsgIndex],
            failed: true,
            errorMessage: err.message || 'Failed to send message'
          };
        }
        return updated;
      });
      
      setError(err.message);
      toast.error("Error", { description: "Failed to communicate with assistant. Click retry to try again." });
    } finally {
      clearTimeout(timeoutId);
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const retryMessage = async (messageContent: string) => {
    // Remove the failed flag from the message first
    setMessages(prev => 
      prev.map(m => 
        m.content === messageContent && m.failed 
          ? { ...m, failed: false, errorMessage: undefined }
          : m
      )
    );
    
    // Clear any existing error state
    setError(null);
    
    // Resend the message using existing sendMessage logic
    await sendMessage(messageContent);
  };

  const clearMessages = () => {
    if (activeConversationId) {
      archiveConversation(activeConversationId);
    }
  };

  const cancelRequest = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  return {
    messages,
    conversations,
    activeConversationId,
    isLoading,
    isLoadingConversations,
    error,
    isOpen,
    isOfferMode,
    userProfile,
    setIsOpen,
    setIsOfferMode,
    setActiveConversationId,
    sendMessage,
    clearMessages,
    createNewConversation,
    archiveConversation,
    cancelRequest,
    retryMessage,
  };
};
