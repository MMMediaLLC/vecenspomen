import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MemorialPost } from '../types';
import { SubmitPost } from './SubmitPost';
import { updateMemorialPost, getContactEmail } from '../lib/posts';
import { auth } from '../lib/firebase';

interface EditPostProps {
  posts: MemorialPost[];
}

export const EditPost: React.FC<EditPostProps> = ({ posts }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const postToEdit = posts.find((p) => p.id === id);
  const [contactEmail, setContactEmail] = useState<string | undefined>();
  const [contactLoaded, setContactLoaded] = useState(false);

  useEffect(() => {
    if (!id) return;
    getContactEmail(id).then((e) => {
      setContactEmail(e);
      setContactLoaded(true);
    });
  }, [id]);

  if (!postToEdit) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-stone-400">
        <p className="font-serif text-2xl text-stone-800 mb-2">Објавата не е пронајдена</p>
        <button onClick={() => navigate('/')} className="text-stone-500 hover:text-stone-900 underline font-light">Врати се на почетна</button>
      </div>
    );
  }

  const handleComplete = async (updatedPost: MemorialPost) => {
    try {
      const adminEmail = auth.currentUser?.email || 'admin@vecenspomen.mk';
      await updateMemorialPost(updatedPost.id, updatedPost, adminEmail);
      navigate('/admin');
      window.scrollTo(0, 0);
      window.location.reload(); // Quick refresh to sync App.tsx state from db since it doesn't wait
    } catch (err) {
      console.error("Error updating post:", err);
      // Fallback
      navigate('/admin');
    }
  };

  if (!contactLoaded) {
    return <div className="min-h-[60vh] flex items-center justify-center text-stone-400">Се вчитува...</div>;
  }

  const initialPost = { ...postToEdit, email: contactEmail || postToEdit.email };
  return <SubmitPost initialPost={initialPost} isEditMode={true} onComplete={handleComplete} />;
};
